import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { createListSchema, filterAndPage } from '../utils/resource.js'
import { inTransaction, listProducts } from '../store/mysqlStore.js'

const productShape = {
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().min(2).max(64),
  category: z.string().trim().min(2).max(80),
  warehouse: z.string().trim().min(2).max(120),
  quantity: z.number().int().min(0),
  reorderLevel: z.number().int().min(0),
  price: z.number().finite().min(0).max(100000000),
}

const createProductSchema = z.object(productShape).strict()
const updateProductSchema = z.object({
  name: productShape.name.optional(),
  sku: productShape.sku.optional(),
  category: productShape.category.optional(),
  warehouse: productShape.warehouse.optional(),
  quantity: productShape.quantity.optional(),
  reorderLevel: productShape.reorderLevel.optional(),
  price: productShape.price.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid product id is required.')
  return parsed
}

async function findProduct(store, id) {
  const [rows] = await store.execute(
    `SELECT p.id, p.name, p.sku, c.name AS category, w.name AS warehouse,
            (i.quantity_on_hand - i.quantity_reserved) AS quantity,
            p.reorder_level AS reorderLevel, p.unit_price AS price,
            i.quantity_on_hand AS onHand, i.quantity_reserved AS reserved,
            i.warehouse_id AS warehouseId, p.category_id AS categoryId
     FROM products p JOIN categories c ON c.id = p.category_id
     JOIN inventory i ON i.product_id = p.id JOIN warehouses w ON w.id = i.warehouse_id
     WHERE p.id = ? AND p.active = TRUE ORDER BY w.id LIMIT 1`,
    [id],
  )
  const product = rows[0]
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'product was not found.')
  product.status = product.quantity === 0 ? 'Out of stock' : product.quantity <= product.reorderLevel ? 'Low stock' : 'In stock'
  return product
}

function withStatus(row) {
  const { onHand, reserved, warehouseId, categoryId, ...product } = row
  product.status = product.quantity === 0 ? 'Out of stock' : product.quantity <= product.reorderLevel ? 'Low stock' : 'In stock'
  return product
}

export function createProductsRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', createListSchema({ sortFields: ['name', 'sku', 'category', 'warehouse', 'quantity', 'reorderLevel', 'price', 'status'] }), async (req, res) => {
    res.json(filterAndPage(await listProducts(store), req.listOptions, ['name', 'sku', 'category', 'warehouse']))
  })

  router.get('/:id', async (req, res) => {
    res.json({ data: withStatus(await findProduct(store, validId(req.params.id))) })
  })

  router.post('/', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(createProductSchema), async (req, res) => {
    const values = req.validated.body
    try {
      const productId = await inTransaction(store, async (connection) => {
        const [[categoryRows], [warehouseRows]] = await Promise.all([
          connection.execute('SELECT id FROM categories WHERE name = ? LIMIT 1', [values.category]),
          connection.execute('SELECT id FROM warehouses WHERE name = ? LIMIT 1', [values.warehouse]),
        ])
        if (!warehouseRows.length) throw new HttpError(400, 'WAREHOUSE_NOT_FOUND', 'The selected warehouse does not exist.')
        if (!categoryRows.length) throw new HttpError(400, 'CATEGORY_NOT_FOUND', 'The selected category does not exist.')
        const [result] = await connection.execute(
          'INSERT INTO products (category_id, sku, name, unit_price, reorder_level) VALUES (?, ?, ?, ?, ?)',
          [categoryRows[0].id, values.sku, values.name, values.price, values.reorderLevel],
        )
        await connection.execute(
          'INSERT INTO inventory (product_id, warehouse_id, quantity_on_hand, quantity_reserved) VALUES (?, ?, ?, 0)',
          [result.insertId, warehouseRows[0].id, values.quantity],
        )
        if (values.quantity > 0) {
          await connection.execute(
            `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason)
             VALUES (?, ?, ?, 'Opening stock', ?, 'Opening stock')`,
            [result.insertId, warehouseRows[0].id, req.user.id, values.quantity],
          )
        }
        const status = values.quantity === 0 ? 'Out of stock' : values.quantity <= values.reorderLevel ? 'Low stock' : 'In stock'
        if (status !== 'In stock') {
          const body = values.quantity === 0
            ? `Out of stock at ${values.warehouse}.`
            : `${values.quantity} units remaining · reorder level is ${values.reorderLevel}.`
          await connection.execute(
            'INSERT INTO notifications (title, body, kind, resource_type, resource_id) VALUES (?, ?, ?, ?, ?)',
            [values.name, body, status, 'product', result.insertId],
          )
        }
        return result.insertId
      })
      const product = withStatus(await findProduct(store, productId))
      res.status(201).json({ data: product })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'SKU_ALREADY_EXISTS', 'A SKU with this sku already exists.')
      throw error
    }
  })

  router.patch('/:id', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(updateProductSchema), async (req, res) => {
    const id = validId(req.params.id)
    const values = req.validated.body
    const current = await findProduct(store, id)
    if (values.warehouse && values.warehouse.toLowerCase() !== current.warehouse.toLowerCase()) {
      const [targets] = await store.execute('SELECT id FROM warehouses WHERE name = ? LIMIT 1', [values.warehouse])
      if (!targets.length) throw new HttpError(400, 'WAREHOUSE_NOT_FOUND', 'The selected warehouse does not exist.')
    }
    if (values.category) {
      const [categories] = await store.execute('SELECT id FROM categories WHERE name = ? LIMIT 1', [values.category])
      if (!categories.length) throw new HttpError(400, 'CATEGORY_NOT_FOUND', 'The selected category does not exist.')
      values.categoryId = categories[0].id
    }
    try {
      await store.getConnection().then(async (connection) => {
        try {
          await connection.beginTransaction()
          const [locked] = await connection.execute(
            `SELECT i.warehouse_id AS warehouseId, i.quantity_on_hand AS onHand,
                    i.quantity_reserved AS reserved, p.reorder_level AS reorderLevel
             FROM products p JOIN inventory i ON i.product_id = p.id
             WHERE p.id = ? ORDER BY i.warehouse_id FOR UPDATE`,
            [id],
          )
          if (!locked.length) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'product was not found.')
          const inventory = locked[0]
          const location = values.warehouse
            ? (await connection.execute('SELECT id FROM warehouses WHERE name = ? LIMIT 1', [values.warehouse]))[0][0]
            : null
          const targetId = location?.id ?? inventory.warehouseId
          if (targetId !== inventory.warehouseId && Number(inventory.reserved) > 0) {
            throw new HttpError(409, 'PRODUCT_HAS_RESERVED_STOCK', 'Release reserved stock before moving this product to another warehouse.')
          }
          const fields = []
          const params = []
          const columnMap = { name: 'name', sku: 'sku', price: 'unit_price', reorderLevel: 'reorder_level', categoryId: 'category_id' }
          for (const [key, column] of Object.entries(columnMap)) {
            if (values[key] !== undefined) {
              fields.push(`${column} = ?`)
              params.push(values[key])
            }
          }
          if (fields.length) {
            params.push(id)
            await connection.execute(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`, params)
          }
          const desiredQuantity = values.quantity ?? (Number(inventory.onHand) - Number(inventory.reserved))
          if (values.quantity !== undefined) {
            const delta = desiredQuantity - (Number(inventory.onHand) - Number(inventory.reserved))
            if (Number(inventory.onHand) + delta < Number(inventory.reserved)) {
              throw new HttpError(409, 'INSUFFICIENT_STOCK', 'Stock cannot be adjusted below reserved quantity.')
            }
            if (delta) {
              await connection.execute('UPDATE inventory SET quantity_on_hand = quantity_on_hand + ? WHERE product_id = ? AND warehouse_id = ?', [delta, id, inventory.warehouseId])
              await connection.execute(
                `INSERT INTO stock_movements (product_id, warehouse_id, user_id, movement_type, quantity_delta, reason)
                 VALUES (?, ?, ?, 'Adjustment', ?, 'Product inventory edit')`,
                [id, inventory.warehouseId, req.user.id, delta],
              )
            }
          }
          const nextReorderLevel = values.reorderLevel ?? Number(inventory.reorderLevel)
          const nextStatus = desiredQuantity === 0 ? 'Out of stock' : desiredQuantity <= nextReorderLevel ? 'Low stock' : 'In stock'
          if (nextStatus !== current.status && nextStatus !== 'In stock') {
            const productName = values.name ?? current.name
            const warehouseName = values.warehouse ?? current.warehouse
            const body = desiredQuantity === 0
              ? `Out of stock at ${warehouseName}.`
              : `${desiredQuantity} units remaining · reorder level is ${nextReorderLevel}.`
            await connection.execute(
              'INSERT INTO notifications (title, body, kind, resource_type, resource_id) VALUES (?, ?, ?, ?, ?)',
              [productName, body, nextStatus, 'product', id],
            )
          }
          if (targetId !== inventory.warehouseId) {
            await connection.execute(
              `INSERT INTO inventory (product_id, warehouse_id, quantity_on_hand, quantity_reserved)
               VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE
               quantity_on_hand = quantity_on_hand + VALUES(quantity_on_hand),
               quantity_reserved = quantity_reserved + VALUES(quantity_reserved)`,
              [id, targetId, inventory.onHand, inventory.reserved],
            )
            await connection.execute('DELETE FROM inventory WHERE product_id = ? AND warehouse_id = ?', [id, inventory.warehouseId])
          }
          await connection.commit()
        } catch (error) {
          await connection.rollback()
          throw error
        } finally {
          connection.release()
        }
      })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'SKU_ALREADY_EXISTS', 'A SKU with this sku already exists.')
      throw error
    }
    res.json({ data: withStatus(await findProduct(store, id)) })
  })

  router.delete('/:id', authorizeRoles(ROLES.ADMIN), async (req, res) => {
    const id = validId(req.params.id)
    await findProduct(store, id)
    const [[sales], [orders], [movements], [inventory]] = await Promise.all([
      store.execute('SELECT id FROM sales_order_items WHERE product_id = ? LIMIT 1', [id]),
      store.execute('SELECT id FROM purchase_order_items WHERE product_id = ? LIMIT 1', [id]),
      store.execute('SELECT id FROM stock_movements WHERE product_id = ? LIMIT 1', [id]),
      store.execute('SELECT product_id FROM inventory WHERE product_id = ? LIMIT 1', [id]),
    ])
    if (sales.length) throw new HttpError(409, 'PRODUCT_IN_USE', 'This product is referenced by a sales order and cannot be deleted.')
    if (orders.length || movements.length || inventory.length) {
      await store.execute('UPDATE products SET active = FALSE WHERE id = ?', [id])
    } else {
      await store.execute('DELETE FROM products WHERE id = ?', [id])
    }
    res.status(204).end()
  })

  return router
}
