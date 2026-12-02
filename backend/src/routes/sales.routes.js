import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { createListSchema, filterAndPage } from '../utils/resource.js'
import { inTransaction, listSalesOrders } from '../store/mysqlStore.js'

const salesStatuses = ['Processing', 'Shipped', 'Delivered', 'Cancelled']
const salesTransitions = {
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
}

const createSalesOrderSchema = z.object({
  customer: z.string().trim().min(2).max(160),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  items: z.array(z.object({
    productId: z.number().int().positive(),
    quantity: z.number().int().positive().max(100000),
  }).strict()).min(1).max(100).refine((items) => new Set(items.map((item) => item.productId)).size === items.length, 'Each product may only appear once.'),
}).strict()

const updateSalesStatusSchema = z.object({ status: z.enum(salesStatuses) }).strict()

function calculateSales(order) {
  const lineItems = order.lineItems || []
  return {
    ...order,
    items: lineItems.length || order.items || 0,
    products: lineItems.map((item) => item.name).join(', ') || order.products,
    quantity: lineItems.reduce((sum, item) => sum + item.quantity, 0) || order.quantity,
  }
}

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid sales order id is required.')
  return parsed
}

async function findOrder(store, id) {
  const orders = await listSalesOrders(store)
  const order = orders.find((item) => Number(item.id) === id)
  if (!order) throw new HttpError(404, 'SALES_ORDER_NOT_FOUND', 'sales order was not found.')
  return calculateSales(order)
}

export function createSalesRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', createListSchema({ sortFields: ['order', 'customer', 'products', 'quantity', 'date', 'total', 'status'] }), async (req, res) => {
    res.json(filterAndPage((await listSalesOrders(store)).map(calculateSales), req.listOptions, ['order', 'customer', 'products', 'status']))
  })

  router.post('/', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER, ROLES.STAFF), validateRequest(createSalesOrderSchema), async (req, res) => {
    const values = req.validated.body
    const order = await inTransaction(store, async (connection) => {
      const allocations = []
      for (const item of values.items) {
        const [products] = await connection.execute(
          `SELECT p.id, p.name, p.sku, p.unit_price AS unitPrice,
                  p.reorder_level AS reorderLevel
           FROM products p WHERE p.id = ? AND p.active = TRUE LIMIT 1 FOR UPDATE`,
          [item.productId],
        )
        if (!products.length) throw new HttpError(400, 'PRODUCT_NOT_FOUND', `Product ${item.productId} was not found.`)
        const product = products[0]
        const [stocks] = await connection.execute(
          `SELECT i.warehouse_id AS warehouseId, w.name AS warehouse,
                  i.quantity_on_hand AS onHand, i.quantity_reserved AS reserved
           FROM inventory i JOIN warehouses w ON w.id = i.warehouse_id
           WHERE i.product_id = ? ORDER BY i.warehouse_id FOR UPDATE`,
          [item.productId],
        )
        let remaining = item.quantity
        const productAllocations = []
        for (const stock of stocks) {
          const available = Number(stock.onHand) - Number(stock.reserved)
          const quantity = Math.min(available, remaining)
          if (quantity > 0) {
            productAllocations.push({ ...stock, product, quantity })
            remaining -= quantity
          }
          if (remaining === 0) break
        }
        if (remaining > 0) throw new HttpError(409, 'INSUFFICIENT_STOCK', `Not enough stock for ${product.name}.`)
        allocations.push(...productAllocations)
      }

      const year = new Date().getUTCFullYear()
      const prefix = `SO-${year}-`
      const [numbers] = await connection.execute(
        'SELECT order_number FROM sales_orders WHERE order_number LIKE ? ORDER BY order_number DESC LIMIT 1 FOR UPDATE',
        [`${prefix}%`],
      )
      const previous = numbers.length ? Number(numbers[0].order_number.slice(prefix.length)) || 0 : 0
      const number = `${prefix}${String(previous + 1).padStart(4, '0')}`
      const [created] = await connection.execute(
        `INSERT INTO sales_orders (order_number, customer_name, status, order_date, created_by)
         VALUES (?, ?, 'Processing', ?, ?)`,
        [number, values.customer, values.date || new Date().toISOString().slice(0, 10), req.user.id],
      )
      for (const allocation of allocations) {
        await connection.execute(
          `INSERT INTO sales_order_items (sales_order_id, product_id, warehouse_id, quantity, unit_price)
           VALUES (?, ?, ?, ?, ?)`,
          [created.insertId, allocation.product.id, allocation.warehouseId, allocation.quantity, allocation.product.unitPrice],
        )
        await connection.execute(
          'UPDATE inventory SET quantity_reserved = quantity_reserved + ? WHERE product_id = ? AND warehouse_id = ?',
          [allocation.quantity, allocation.product.id, allocation.warehouseId],
        )
        await connection.execute(
          `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason, reference_type, reference_id)
           VALUES (?, ?, ?, 'Reservation', ?, ?, 'sales_order', ?)`,
          [allocation.product.id, allocation.warehouseId, req.user.id, -allocation.quantity, `Sales order ${number}`, created.insertId],
        )
        const before = Number(allocation.onHand) - Number(allocation.reserved)
        const after = before - allocation.quantity
        const was = before === 0 ? 'Out of stock' : before <= allocation.product.reorderLevel ? 'Low stock' : 'In stock'
        const now = after === 0 ? 'Out of stock' : after <= allocation.product.reorderLevel ? 'Low stock' : 'In stock'
        if (was !== now && now !== 'In stock') {
          const body = after === 0
            ? `Out of stock at ${allocation.warehouse}.`
            : `${after} units remaining · reorder level is ${allocation.product.reorderLevel}.`
          await connection.execute(
            'INSERT INTO notifications (title, body, kind, resource_type, resource_id) VALUES (?, ?, ?, ?, ?)',
            [allocation.product.name, body, now, 'product', allocation.product.id],
          )
        }
      }
      return created.insertId
    })
    res.status(201).json({ data: await findOrder(store, Number(order)) })
  })

  router.get('/:id', async (req, res) => {
    res.json({ data: await findOrder(store, validId(req.params.id)) })
  })

  router.patch('/:id/status', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER, ROLES.STAFF), validateRequest(updateSalesStatusSchema), async (req, res) => {
    const id = validId(req.params.id)
    const nextStatus = req.validated.body.status
    await inTransaction(store, async (connection) => {
      const [orders] = await connection.execute(
        'SELECT id, order_number AS number, status FROM sales_orders WHERE id = ? FOR UPDATE',
        [id],
      )
      if (!orders.length) throw new HttpError(404, 'SALES_ORDER_NOT_FOUND', 'sales order was not found.')
      const order = orders[0]
      if (nextStatus !== order.status && !salesTransitions[order.status].includes(nextStatus)) {
        throw new HttpError(409, 'INVALID_ORDER_TRANSITION', `A ${order.status} sales order cannot transition to ${nextStatus}.`)
      }
      if (nextStatus === order.status) return
      if (order.status === 'Processing' && nextStatus === 'Cancelled') {
        const [lines] = await connection.execute(
          `SELECT soi.product_id AS productId, soi.warehouse_id AS warehouseId,
                  soi.quantity, p.name, p.reorder_level AS reorderLevel,
                  i.quantity_on_hand AS onHand, i.quantity_reserved AS reserved,
                  w.name AS warehouse
           FROM sales_order_items soi
           JOIN products p ON p.id = soi.product_id
           JOIN inventory i ON i.product_id = soi.product_id AND i.warehouse_id = soi.warehouse_id
           JOIN warehouses w ON w.id = soi.warehouse_id
           WHERE soi.sales_order_id = ? FOR UPDATE`,
          [id],
        )
        for (const line of lines) {
          await connection.execute(
            'UPDATE inventory SET quantity_reserved = quantity_reserved - ? WHERE product_id = ? AND warehouse_id = ?',
            [line.quantity, line.productId, line.warehouseId],
          )
          await connection.execute(
            `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason, reference_type, reference_id)
             VALUES (?, ?, ?, 'Reservation release', ?, ?, 'sales_order', ?)`,
            [line.productId, line.warehouseId, req.user.id, line.quantity, `Cancelled sales order ${order.number}`, id],
          )
          const before = Number(line.onHand) - Number(line.reserved)
          const after = before + Number(line.quantity)
          const was = before === 0 ? 'Out of stock' : before <= Number(line.reorderLevel) ? 'Low stock' : 'In stock'
          const now = after === 0 ? 'Out of stock' : after <= Number(line.reorderLevel) ? 'Low stock' : 'In stock'
          if (was !== now && now !== 'In stock') {
            const body = after === 0
              ? `Out of stock at ${line.warehouse}.`
              : `${after} units remaining · reorder level is ${line.reorderLevel}.`
            await connection.execute(
              'INSERT INTO notifications (title, body, kind, resource_type, resource_id) VALUES (?, ?, ?, ?, ?)',
              [line.name, body, now, 'product', line.productId],
            )
          }
        }
      }
      if (order.status === 'Processing' && nextStatus === 'Shipped') {
        const [lines] = await connection.execute(
          'SELECT product_id AS productId, warehouse_id AS warehouseId, quantity FROM sales_order_items WHERE sales_order_id = ? FOR UPDATE',
          [id],
        )
        for (const line of lines) {
          const [result] = await connection.execute(
            `UPDATE inventory SET quantity_on_hand = quantity_on_hand - ?,
                                  quantity_reserved = quantity_reserved - ?
             WHERE product_id = ? AND warehouse_id = ? AND quantity_reserved >= ? AND quantity_on_hand >= ?`,
            [line.quantity, line.quantity, line.productId, line.warehouseId, line.quantity, line.quantity],
          )
          if (result.affectedRows !== 1) throw new HttpError(409, 'INSUFFICIENT_STOCK', 'Reserved stock is no longer available.')
          await connection.execute(
            `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason, reference_type, reference_id)
             VALUES (?, ?, ?, 'Shipment', ?, ?, 'sales_order', ?)`,
            [line.productId, line.warehouseId, req.user.id, -line.quantity, `Sales order ${order.number}`, id],
          )
        }
      }
      await connection.execute('UPDATE sales_orders SET status = ? WHERE id = ?', [nextStatus, id])
    })
    res.json({ data: await findOrder(store, id) })
  })

  router.delete('/:id', authorizeRoles(ROLES.ADMIN), async (req, res) => {
    const id = validId(req.params.id)
    await inTransaction(store, async (connection) => {
      const [orders] = await connection.execute('SELECT status FROM sales_orders WHERE id = ? FOR UPDATE', [id])
      if (!orders.length) throw new HttpError(404, 'SALES_ORDER_NOT_FOUND', 'sales order was not found.')
      if (orders[0].status !== 'Cancelled') throw new HttpError(409, 'ORDER_NOT_DELETABLE', 'Only cancelled sales orders can be deleted.')
      await connection.execute('DELETE FROM sales_orders WHERE id = ?', [id])
    })
    res.status(204).end()
  })

  return router
}
