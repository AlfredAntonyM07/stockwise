import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { createListSchema, filterAndPage } from '../utils/resource.js'
import { inTransaction, listPurchaseOrders } from '../store/mysqlStore.js'

const orderStatuses = ['Draft', 'Pending', 'Approved', 'Ordered', 'Received', 'Cancelled']
const statusTransitions = {
  Draft: ['Pending', 'Cancelled'],
  Pending: ['Approved', 'Cancelled'],
  Approved: ['Ordered', 'Cancelled'],
  Ordered: ['Received', 'Cancelled'],
  Received: [],
  Cancelled: [],
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.')
const createOrderSchema = z.object({
  supplier: z.string().trim().min(2).max(160),
  orderDate: dateSchema,
  expected: dateSchema,
  items: z.number().int().min(1).max(10000).optional(),
  total: z.number().finite().min(0).max(1000000000).optional(),
  lineItems: z.array(z.object({
    productId: z.number().int().positive(),
    warehouseId: z.number().int().positive(),
    quantity: z.number().int().positive().max(100000),
    unitCost: z.number().finite().min(0).max(100000000),
  }).strict()).min(1).max(100).optional().refine(
    (lines) => !lines || new Set(lines.map((line) => `${line.productId}:${line.warehouseId}`)).size === lines.length,
    'A product may only appear once per warehouse.',
  ),
  status: z.enum(orderStatuses).default('Draft'),
}).strict().refine((value) => value.expected >= value.orderDate, {
  path: ['expected'],
  message: 'Expected delivery must be on or after the order date.',
}).refine((value) => !value.lineItems || value.lineItems.reduce((sum, item) => sum + item.quantity * item.unitCost, 0) <= 1000000000, {
  path: ['lineItems'],
  message: 'Combined line-item total cannot exceed 1000000000.',
}).refine((value) => value.lineItems?.length || (value.items !== undefined && value.total !== undefined), {
  message: 'Provide lineItems or both items and total.',
})

const updateOrderSchema = z.object({
  supplier: z.string().trim().min(2).max(160).optional(),
  expected: dateSchema.optional(),
  items: z.number().int().min(1).max(10000).optional(),
  total: z.number().finite().min(0).max(1000000000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

const updateStatusSchema = z.object({ status: z.enum(orderStatuses) }).strict()

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid purchase order id is required.')
  return parsed
}

async function findOrder(store, id) {
  const order = (await listPurchaseOrders(store)).find((item) => Number(item.id) === id)
  if (!order) throw new HttpError(404, 'PURCHASE_ORDER_NOT_FOUND', 'purchase order was not found.')
  return order
}

async function getSupplier(store, name) {
  const [rows] = await store.execute(
    'SELECT id, name, status FROM suppliers WHERE LOWER(name) = LOWER(?) LIMIT 1',
    [name],
  )
  if (!rows.length) throw new HttpError(400, 'SUPPLIER_NOT_FOUND', 'The selected supplier does not exist.')
  if (rows[0].status !== 'Active') throw new HttpError(409, 'SUPPLIER_ON_HOLD', 'Purchase orders cannot be created for a supplier on hold.')
  return rows[0]
}

export function createPurchaseOrdersRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', createListSchema({ sortFields: ['number', 'supplier', 'orderDate', 'expected', 'items', 'total', 'status'] }), async (req, res) => {
    res.json(filterAndPage(await listPurchaseOrders(store), req.listOptions, ['number', 'supplier', 'status']))
  })

  router.post('/', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(createOrderSchema), async (req, res) => {
    const values = req.validated.body
    const supplier = await getSupplier(store, values.supplier)
    const year = new Date().getUTCFullYear()
    const prefix = `PO-${year}-`
    try {
      const id = await inTransaction(store, async (connection) => {
        const [existing] = await connection.execute(
          'SELECT order_number FROM purchase_orders WHERE order_number LIKE ? ORDER BY order_number DESC LIMIT 1 FOR UPDATE',
          [`${prefix}%`],
        )
        const next = existing.length ? Number(existing[0].order_number.slice(prefix.length)) || 0 : 0
        const number = `${prefix}${String(next + 1).padStart(3, '0')}`
        const lineItems = values.lineItems || []
        if (lineItems.length) {
          for (const item of lineItems) {
            const [[products], [warehouses]] = await Promise.all([
              connection.execute('SELECT id FROM products WHERE id = ? AND active = TRUE LIMIT 1', [item.productId]),
              connection.execute('SELECT id FROM warehouses WHERE id = ? LIMIT 1', [item.warehouseId]),
            ])
            if (!products.length) throw new HttpError(400, 'PRODUCT_NOT_FOUND', `Product ${item.productId} was not found.`)
            if (!warehouses.length) throw new HttpError(400, 'WAREHOUSE_NOT_FOUND', `Warehouse ${item.warehouseId} was not found.`)
          }
        }
        const itemCount = lineItems.length ? lineItems.length : values.items
        const total = lineItems.length
          ? Math.round(lineItems.reduce((sum, item) => sum + item.quantity * item.unitCost, 0) * 100) / 100
          : values.total
        const [created] = await connection.execute(
          `INSERT INTO purchase_orders
           (order_number, supplier_id, status, order_date, expected_delivery_date, created_by, api_item_count, api_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            number, supplier.id, values.status, values.orderDate, values.expected, req.user.id,
            lineItems.length ? null : itemCount, lineItems.length ? null : total,
          ],
        )
        for (const item of lineItems) {
          await connection.execute(
            `INSERT INTO purchase_order_items
             (purchase_order_id, product_id, warehouse_id, quantity_ordered, unit_cost)
             VALUES (?, ?, ?, ?, ?)`,
            [created.insertId, item.productId, item.warehouseId, item.quantity, item.unitCost],
          )
        }
        if (values.status === 'Received') {
          for (const item of lineItems) {
            await connection.execute(
              `INSERT INTO inventory (product_id, warehouse_id, quantity_on_hand, quantity_reserved)
               VALUES (?, ?, ?, 0) ON DUPLICATE KEY UPDATE quantity_on_hand = quantity_on_hand + VALUES(quantity_on_hand)`,
              [item.productId, item.warehouseId, item.quantity],
            )
            await connection.execute(
              `UPDATE purchase_order_items SET quantity_received = quantity_ordered
               WHERE purchase_order_id = ? AND product_id = ? AND warehouse_id = ?`,
              [created.insertId, item.productId, item.warehouseId],
            )
            await connection.execute(
              `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason, reference_type, reference_id)
               VALUES (?, ?, ?, 'Purchase receipt', ?, ?, 'purchase_order', ?)`,
              [item.productId, item.warehouseId, req.user.id, item.quantity, `Purchase order ${number}`, created.insertId],
            )
          }
        }
        return created.insertId
      })
      res.status(201).json({ data: await findOrder(store, Number(id)) })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'ORDER_NUMBER_ALREADY_EXISTS', 'A purchase order with this number already exists.')
      throw error
    }
  })

  router.get('/:id', async (req, res) => {
    res.json({ data: await findOrder(store, validId(req.params.id)) })
  })

  router.patch('/:id', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(updateOrderSchema), async (req, res) => {
    const id = validId(req.params.id)
    const order = await findOrder(store, id)
    if (order.status !== 'Draft') throw new HttpError(409, 'ORDER_NOT_EDITABLE', 'Only draft purchase orders can be edited.')
    const values = req.validated.body
    let supplierId
    if (values.supplier) supplierId = (await getSupplier(store, values.supplier)).id
    const expected = values.expected || order.expected
    if (expected < order.orderDate) throw new HttpError(400, 'INVALID_DELIVERY_DATE', 'Expected delivery must be on or after the order date.')
    const fields = []
    const params = []
    if (supplierId !== undefined) { fields.push('supplier_id = ?'); params.push(supplierId) }
    if (values.expected !== undefined) { fields.push('expected_delivery_date = ?'); params.push(values.expected) }
    if (values.items !== undefined) { fields.push('api_item_count = ?'); params.push(values.items) }
    if (values.total !== undefined) { fields.push('api_total = ?'); params.push(values.total) }
    params.push(id)
    await store.execute(`UPDATE purchase_orders SET ${fields.join(', ')} WHERE id = ?`, params)
    res.json({ data: await findOrder(store, id) })
  })

  router.patch('/:id/status', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(updateStatusSchema), async (req, res) => {
    const id = validId(req.params.id)
    const nextStatus = req.validated.body.status
    await inTransaction(store, async (connection) => {
      const [orders] = await connection.execute(
        'SELECT id, order_number AS number, status FROM purchase_orders WHERE id = ? FOR UPDATE',
        [id],
      )
      if (!orders.length) throw new HttpError(404, 'PURCHASE_ORDER_NOT_FOUND', 'purchase order was not found.')
      const order = orders[0]
      if (nextStatus !== order.status && !statusTransitions[order.status].includes(nextStatus)) {
        throw new HttpError(409, 'INVALID_ORDER_TRANSITION', `A ${order.status} order cannot transition to ${nextStatus}.`)
      }
      if (order.status === nextStatus) return
      if (nextStatus === 'Received') {
        const [items] = await connection.execute(
          `SELECT poi.product_id AS productId, poi.warehouse_id AS warehouseId,
                  poi.quantity_ordered AS ordered, poi.quantity_received AS received
           FROM purchase_order_items poi WHERE poi.purchase_order_id = ? FOR UPDATE`,
          [id],
        )
        for (const item of items) {
          const quantity = Number(item.ordered) - Number(item.received)
          if (quantity <= 0) continue
          await connection.execute(
            `INSERT INTO inventory (product_id, warehouse_id, quantity_on_hand, quantity_reserved)
             VALUES (?, ?, ?, 0) ON DUPLICATE KEY UPDATE quantity_on_hand = quantity_on_hand + VALUES(quantity_on_hand)`,
            [item.productId, item.warehouseId, quantity],
          )
          await connection.execute(
            'UPDATE purchase_order_items SET quantity_received = quantity_ordered WHERE purchase_order_id = ? AND product_id = ? AND warehouse_id = ?',
            [id, item.productId, item.warehouseId],
          )
          await connection.execute(
            `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason, reference_type, reference_id)
             VALUES (?, ?, ?, 'Purchase receipt', ?, ?, 'purchase_order', ?)`,
            [item.productId, item.warehouseId, req.user.id, quantity, `Purchase order ${order.number}`, id],
          )
        }
      }
      await connection.execute('UPDATE purchase_orders SET status = ? WHERE id = ?', [nextStatus, id])
    })
    res.json({ data: await findOrder(store, id) })
  })

  router.delete('/:id', authorizeRoles(ROLES.ADMIN), async (req, res) => {
    const id = validId(req.params.id)
    const order = await findOrder(store, id)
    if (order.status !== 'Draft') throw new HttpError(409, 'ORDER_NOT_DELETABLE', 'Only draft purchase orders can be deleted.')
    await store.execute('DELETE FROM purchase_orders WHERE id = ?', [id])
    res.status(204).end()
  })

  return router
}
