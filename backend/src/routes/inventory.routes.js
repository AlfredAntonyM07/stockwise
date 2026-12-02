import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { createListSchema, filterAndPage } from '../utils/resource.js'
import { inTransaction, listProducts, listStockMovements } from '../store/mysqlStore.js'

const adjustmentSchema = z.object({
  productId: z.number().int().positive(),
  delta: z.number().int().refine((value) => value !== 0, 'delta cannot be zero.'),
  reason: z.string().trim().min(3).max(240),
}).strict()

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid stock movement id is required.')
  return parsed
}

function stockStatus(quantity, reorderLevel) {
  return quantity === 0 ? 'Out of stock' : quantity <= reorderLevel ? 'Low stock' : 'In stock'
}

export function createInventoryRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', createListSchema({ sortFields: ['name', 'sku', 'category', 'warehouse', 'quantity', 'status'] }), async (req, res) => {
    res.json(filterAndPage(await listProducts(store), req.listOptions, ['name', 'sku', 'category', 'warehouse']))
  })

  router.get('/low-stock', async (req, res) => {
    const products = (await listProducts(store)).filter((item) => item.quantity <= item.reorderLevel)
    res.json({ data: products, meta: { total: products.length } })
  })

  router.get('/movements', createListSchema({ sortFields: ['date', 'sku', 'productName', 'warehouse', 'quantity', 'direction'] }), async (req, res) => {
    res.json(filterAndPage(await listStockMovements(store), req.listOptions, ['sku', 'productName', 'warehouse', 'reason']))
  })

  router.get('/movements/:id', async (req, res) => {
    const id = validId(req.params.id)
    const [rows] = await store.execute(
      `SELECT sm.id, sm.product_id AS productId, p.sku, p.name AS productName,
              w.name AS warehouse, IF(sm.quantity_delta > 0, 'inbound', 'outbound') AS direction,
              ABS(sm.quantity_delta) AS quantity, sm.reason, sm.user_id AS userId,
              sm.created_at AS date, sm.movement_type AS movementType
       FROM stock_movements sm JOIN products p ON p.id = sm.product_id
       JOIN warehouses w ON w.id = sm.warehouse_id WHERE sm.id = ? LIMIT 1`,
      [id],
    )
    if (!rows.length) throw new HttpError(404, 'STOCK_MOVEMENT_NOT_FOUND', 'stock movement was not found.')
    res.json({ data: rows[0] })
  })

  router.post('/adjustments', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER, ROLES.STAFF), validateRequest(adjustmentSchema), async (req, res) => {
    const { productId, delta, reason } = req.validated.body
    const saved = await inTransaction(store, async (connection) => {
      const [rows] = await connection.execute(
        `SELECT p.id, p.name, p.sku, p.reorder_level AS reorderLevel,
                i.warehouse_id AS warehouseId, w.name AS warehouse,
                i.quantity_on_hand AS onHand, i.quantity_reserved AS reserved
         FROM products p JOIN inventory i ON i.product_id = p.id
         JOIN warehouses w ON w.id = i.warehouse_id
         WHERE p.id = ? AND p.active = TRUE ORDER BY w.id LIMIT 1 FOR UPDATE`,
        [productId],
      )
      if (!rows.length) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'product was not found.')
      const row = rows[0]
      const quantity = Number(row.onHand) - Number(row.reserved)
      const previousStatus = stockStatus(quantity, Number(row.reorderLevel))
      if (quantity + delta < 0 || Number(row.onHand) + delta < Number(row.reserved)) {
        throw new HttpError(409, 'INSUFFICIENT_STOCK', 'Stock cannot be adjusted below zero.')
      }
      await connection.execute(
        'UPDATE inventory SET quantity_on_hand = quantity_on_hand + ? WHERE product_id = ? AND warehouse_id = ?',
        [delta, productId, row.warehouseId],
      )
      const [movementResult] = await connection.execute(
        `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason)
         VALUES (?, ?, ?, 'Adjustment', ?, ?)`,
        [productId, row.warehouseId, req.user.id, delta, reason],
      )
      const nextQuantity = quantity + delta
      const status = stockStatus(nextQuantity, Number(row.reorderLevel))
      if (status !== previousStatus && status !== 'In stock') {
        const body = nextQuantity === 0
          ? `Out of stock at ${row.warehouse}.`
          : `${nextQuantity} units remaining · reorder level is ${row.reorderLevel}.`
        await connection.execute(
          'INSERT INTO notifications (title, body, kind, resource_type, resource_id) VALUES (?, ?, ?, ?, ?)',
          [row.name, body, status, 'product', productId],
        )
      }
      const product = {
        id: Number(row.id), name: row.name, sku: row.sku, category: '',
        warehouse: row.warehouse, quantity: nextQuantity,
        reorderLevel: Number(row.reorderLevel), price: 0, status,
      }
      const movement = {
        id: Number(movementResult.insertId), productId: Number(productId),
        sku: row.sku, productName: row.name, warehouse: row.warehouse,
        direction: delta > 0 ? 'inbound' : 'outbound', quantity: Math.abs(delta),
        reason, userId: req.user.id, date: new Date().toISOString(), movementType: 'Adjustment',
      }
      return { product, movement }
    })
    const [fullProduct] = await store.execute(
      `SELECT c.name AS category, p.unit_price AS price FROM products p
       JOIN categories c ON c.id = p.category_id WHERE p.id = ?`,
      [productId],
    )
    Object.assign(saved.product, fullProduct[0])
    res.status(201).json({ data: saved })
  })

  router.post('/reorder-alerts/:productId', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), async (req, res) => {
    const productId = validId(req.params.productId)
    const [rows] = await store.execute(
      `SELECT p.id, p.name, p.reorder_level AS reorderLevel,
              (i.quantity_on_hand - i.quantity_reserved) AS quantity, w.name AS warehouse
       FROM products p JOIN inventory i ON i.product_id = p.id
       JOIN warehouses w ON w.id = i.warehouse_id
       WHERE p.id = ? AND p.active = TRUE ORDER BY w.id LIMIT 1`,
      [productId],
    )
    const product = rows[0]
    if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'product was not found.')
    if (product.quantity > product.reorderLevel) throw new HttpError(409, 'REORDER_NOT_REQUIRED', 'Product stock is above its reorder level.')
    const kind = product.quantity === 0 ? 'Out of stock' : 'Low stock'
    const text = `${product.quantity} units at ${product.warehouse}; reorder level is ${product.reorderLevel}.`
    const [result] = await store.execute(
      'INSERT INTO notifications (title, body, kind, resource_type, resource_id) VALUES (?, ?, ?, ?, ?)',
      [`Reorder recommended: ${product.name}`, text, kind, 'product', productId],
    )
    res.status(201).json({
      data: { id: Number(result.insertId), title: `Reorder recommended: ${product.name}`, text, kind, time: new Date().toISOString(), read: false },
    })
  })

  return router
}
