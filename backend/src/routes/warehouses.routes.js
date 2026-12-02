import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { createListSchema, filterAndPage } from '../utils/resource.js'
import { listProducts, listWarehouses } from '../store/mysqlStore.js'

const warehouseShape = {
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(32),
  location: z.string().trim().min(2).max(160),
  capacity: z.number().int().positive().max(100000000),
  manager: z.string().trim().min(2).max(120),
}

const createWarehouseSchema = z.object(warehouseShape).strict()
const updateWarehouseSchema = z.object({
  name: warehouseShape.name.optional(),
  code: warehouseShape.code.optional(),
  location: warehouseShape.location.optional(),
  capacity: warehouseShape.capacity.optional(),
  manager: warehouseShape.manager.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid warehouse id is required.')
  return parsed
}

async function findWarehouse(store, id) {
  const warehouse = (await listWarehouses(store)).find((item) => Number(item.id) === id)
  if (!warehouse) throw new HttpError(404, 'WAREHOUSE_NOT_FOUND', 'warehouse was not found.')
  return warehouse
}

function mapDuplicate(error) {
  if (error.code === 'ER_DUP_ENTRY') {
    if (error.message.includes('uq_warehouses_code')) {
      throw new HttpError(409, 'WAREHOUSE_CODE_ALREADY_EXISTS', 'A warehouse code with this code already exists.')
    }
    throw new HttpError(409, 'WAREHOUSE_ALREADY_EXISTS', 'A warehouse with this name already exists.')
  }
  throw error
}

async function resolveManager(store, manager) {
  const [users] = await store.execute('SELECT id FROM users WHERE full_name = ? LIMIT 1', [manager])
  return users[0]?.id ?? null
}

export function createWarehousesRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', createListSchema({ sortFields: ['name', 'code', 'location', 'capacity', 'used', 'products', 'manager'] }), async (req, res) => {
    res.json(filterAndPage(await listWarehouses(store), req.listOptions, ['name', 'code', 'location', 'manager']))
  })

  router.post('/', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(createWarehouseSchema), async (req, res) => {
    const values = req.validated.body
    try {
      const managerId = await resolveManager(store, values.manager)
      const [result] = await store.execute(
        `INSERT INTO warehouses (code, name, location, capacity_units, manager_user_id, manager_name)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [values.code, values.name, values.location, values.capacity, managerId, values.manager],
      )
      res.status(201).json({ data: await findWarehouse(store, Number(result.insertId)) })
    } catch (error) {
      mapDuplicate(error)
    }
  })

  router.get('/:id', async (req, res) => res.json({ data: await findWarehouse(store, validId(req.params.id)) }))

  router.get('/:id/allocations', async (req, res) => {
    const warehouse = await findWarehouse(store, validId(req.params.id))
    const allocations = (await listProducts(store)).filter((item) => item.warehouse.toLowerCase() === warehouse.name.toLowerCase())
    res.json({ data: allocations, meta: { total: allocations.length, warehouseId: warehouse.id } })
  })

  router.patch('/:id', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(updateWarehouseSchema), async (req, res) => {
    const id = validId(req.params.id)
    const warehouse = await findWarehouse(store, id)
    const values = req.validated.body
    if (values.capacity !== undefined && values.capacity < warehouse.used) {
      throw new HttpError(409, 'CAPACITY_BELOW_USAGE', 'Warehouse capacity cannot be less than the currently used capacity.')
    }
    const mapping = { name: 'name', code: 'code', location: 'location', capacity: 'capacity_units' }
    const fields = []
    const params = []
    for (const [key, column] of Object.entries(mapping)) {
      if (values[key] !== undefined) { fields.push(`${column} = ?`); params.push(values[key]) }
    }
    if (values.manager !== undefined) {
      fields.push('manager_user_id = ?', 'manager_name = ?')
      params.push(await resolveManager(store, values.manager), values.manager)
    }
    params.push(id)
    try {
      await store.execute(`UPDATE warehouses SET ${fields.join(', ')} WHERE id = ?`, params)
    } catch (error) {
      mapDuplicate(error)
    }
    res.json({ data: await findWarehouse(store, id) })
  })

  router.delete('/:id', authorizeRoles(ROLES.ADMIN), async (req, res) => {
    const id = validId(req.params.id)
    await findWarehouse(store, id)
    const [[inventory], [movements], [purchaseLines], [salesLines]] = await Promise.all([
      store.execute('SELECT product_id FROM inventory WHERE warehouse_id = ? LIMIT 1', [id]),
      store.execute('SELECT id FROM stock_movements WHERE warehouse_id = ? LIMIT 1', [id]),
      store.execute('SELECT id FROM purchase_order_items WHERE warehouse_id = ? LIMIT 1', [id]),
      store.execute('SELECT id FROM sales_order_items WHERE warehouse_id = ? LIMIT 1', [id]),
    ])
    if (inventory.length || movements.length || purchaseLines.length || salesLines.length) {
      throw new HttpError(409, 'WAREHOUSE_IN_USE', 'Move allocated products before deleting this warehouse.')
    }
    await store.execute('DELETE FROM warehouses WHERE id = ?', [id])
    res.status(204).end()
  })

  return router
}
