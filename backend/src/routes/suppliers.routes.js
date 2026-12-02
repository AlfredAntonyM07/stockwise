import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { createListSchema, filterAndPage } from '../utils/resource.js'
import { listSuppliers } from '../store/mysqlStore.js'

const supplierShape = {
  name: z.string().trim().min(2).max(160),
  contact: z.string().trim().min(2).max(120),
  email: z.string().email().max(254),
  phone: z.string().trim().min(5).max(40),
  location: z.string().trim().min(2).max(160),
  products: z.number().int().min(0).max(100000).optional().default(0),
  status: z.enum(['Active', 'On hold']),
}

const createSupplierSchema = z.object(supplierShape).strict()
const updateSupplierSchema = z.object({
  name: supplierShape.name.optional(),
  contact: supplierShape.contact.optional(),
  email: supplierShape.email.optional(),
  phone: supplierShape.phone.optional(),
  location: supplierShape.location.optional(),
  products: z.number().int().min(0).max(100000).optional(),
  status: supplierShape.status.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid supplier id is required.')
  return parsed
}

async function findSupplier(store, id) {
  const supplier = (await listSuppliers(store)).find((item) => Number(item.id) === id)
  if (!supplier) throw new HttpError(404, 'SUPPLIER_NOT_FOUND', 'supplier was not found.')
  return supplier
}

function mapDuplicate(error) {
  if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'SUPPLIER_EMAIL_ALREADY_EXISTS', 'A supplier with this email already exists.')
  throw error
}

export function createSuppliersRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', createListSchema({ sortFields: ['name', 'contact', 'email', 'location', 'products', 'status'] }), async (req, res) => {
    res.json(filterAndPage(await listSuppliers(store), req.listOptions, ['name', 'contact', 'email', 'phone', 'location']))
  })

  router.get('/:id', async (req, res) => res.json({ data: await findSupplier(store, validId(req.params.id)) }))

  router.post('/', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(createSupplierSchema), async (req, res) => {
    const values = req.validated.body
    try {
      const [result] = await store.execute(
        `INSERT INTO suppliers (name, contact_name, email, phone, location, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [values.name, values.contact, values.email.trim().toLowerCase(), values.phone, values.location, values.status],
      )
      res.status(201).json({ data: await findSupplier(store, Number(result.insertId)) })
    } catch (error) {
      mapDuplicate(error)
    }
  })

  router.patch('/:id', authorizeRoles(ROLES.ADMIN, ROLES.MANAGER), validateRequest(updateSupplierSchema), async (req, res) => {
    const id = validId(req.params.id)
    await findSupplier(store, id)
    const values = req.validated.body
    const fields = []
    const params = []
    const mapping = { name: 'name', contact: 'contact_name', email: 'email', phone: 'phone', location: 'location', status: 'status' }
    for (const [key, column] of Object.entries(mapping)) {
      if (values[key] !== undefined) {
        fields.push(`${column} = ?`)
        params.push(key === 'email' ? values[key].trim().toLowerCase() : values[key])
      }
    }
    params.push(id)
    try {
      await store.execute(`UPDATE suppliers SET ${fields.join(', ')} WHERE id = ?`, params)
    } catch (error) {
      mapDuplicate(error)
    }
    res.json({ data: await findSupplier(store, id) })
  })

  router.delete('/:id', authorizeRoles(ROLES.ADMIN), async (req, res) => {
    const id = validId(req.params.id)
    await findSupplier(store, id)
    const [orders] = await store.execute('SELECT id FROM purchase_orders WHERE supplier_id = ? LIMIT 1', [id])
    if (orders.length) throw new HttpError(409, 'SUPPLIER_IN_USE', 'This supplier is referenced by a purchase order and cannot be deleted.')
    await store.execute('DELETE FROM suppliers WHERE id = ?', [id])
    res.status(204).end()
  })

  return router
}
