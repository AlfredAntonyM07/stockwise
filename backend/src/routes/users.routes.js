import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { ROLE_VALUES, ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { publicUser } from '../utils/publicUser.js'
import { getUserById, inTransaction, listUsers } from '../store/mysqlStore.js'

const createUserSchema = z.object({
  email: z.string().email().max(254),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(12).max(128),
  role: z.enum(ROLE_VALUES).default(ROLES.STAFF),
  active: z.boolean().default(true),
}).strict()

const updateUserSchema = z.object({
  email: z.string().email().max(254).optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  role: z.enum(ROLE_VALUES).optional(),
  active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

function assertDuplicate(error) {
  if (error.code === 'ER_DUP_ENTRY') {
    throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'A user with this email already exists.')
  }
  throw error
}

export function createUsersRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))
  router.use(authorizeRoles(ROLES.ADMIN))

  router.get('/', async (req, res) => {
    res.json({ data: (await listUsers(store)).map(publicUser) })
  })

  router.post('/', validateRequest(createUserSchema), async (req, res) => {
    const values = req.validated.body
    const [roles] = await store.execute('SELECT id FROM roles WHERE name = ? LIMIT 1', [values.role])
    const passwordHash = await bcrypt.hash(values.password, config.BCRYPT_ROUNDS)
    let result
    try {
      ;[result] = await store.execute(
        'INSERT INTO users (role_id, email, password_hash, full_name, active) VALUES (?, ?, ?, ?, ?)',
        [roles[0].id, values.email.trim().toLowerCase(), passwordHash, values.fullName, values.active],
      )
    } catch (error) {
      assertDuplicate(error)
    }
    const user = await getUserById(store, result.insertId)
    res.status(201).json({ data: { user: publicUser(user) } })
  })

  router.get('/:id', async (req, res) => {
    const user = await getUserById(store, req.params.id)
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User was not found.')
    res.json({ data: { user: publicUser(user) } })
  })

  router.patch('/:id', validateRequest(updateUserSchema), async (req, res) => {
    const values = req.validated.body
    const user = await getUserById(store, req.params.id)
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User was not found.')
    if (user.id === req.user.id && values.active === false) {
      throw new HttpError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account.')
    }
    try {
      await inTransaction(store, async (connection) => {
        if (user.role === ROLES.ADMIN && user.active && (values.active === false || (values.role && values.role !== ROLES.ADMIN))) {
          const [admins] = await connection.execute(
            `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
             WHERE r.name = ? AND u.active = TRUE FOR UPDATE`,
            [ROLES.ADMIN],
          )
          if (admins.length === 1) throw new HttpError(409, 'LAST_ACTIVE_ADMIN', 'The last active administrator cannot be removed or demoted.')
        }
        const fields = []
        const params = []
        const mappings = { email: 'email', fullName: 'full_name', active: 'active' }
        for (const [key, column] of Object.entries(mappings)) {
          if (values[key] !== undefined) {
            fields.push(`${column} = ?`)
            params.push(key === 'email' ? values[key].trim().toLowerCase() : values[key])
          }
        }
        if (values.role) {
          const [roles] = await connection.execute('SELECT id FROM roles WHERE name = ? LIMIT 1', [values.role])
          fields.push('role_id = ?')
          params.push(roles[0].id)
        }
        fields.push('token_version = token_version + 1')
        params.push(user.id)
        await connection.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params)
      })
    } catch (error) {
      assertDuplicate(error)
    }
    res.json({ data: { user: publicUser(await getUserById(store, user.id)) } })
  })

  router.delete('/:id', async (req, res) => {
    const user = await getUserById(store, req.params.id)
    if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User was not found.')
    if (user.id === req.user.id) throw new HttpError(400, 'CANNOT_DELETE_SELF', 'You cannot delete your own account.')
    await inTransaction(store, async (connection) => {
      if (user.role === ROLES.ADMIN && user.active) {
        const [admins] = await connection.execute(
          `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
           WHERE r.name = ? AND u.active = TRUE FOR UPDATE`,
          [ROLES.ADMIN],
        )
        if (admins.length === 1) throw new HttpError(409, 'LAST_ACTIVE_ADMIN', 'The last active administrator cannot be deleted.')
      }
      await connection.execute('DELETE FROM users WHERE id = ?', [user.id])
    })
    res.status(204).end()
  })

  return router
}
