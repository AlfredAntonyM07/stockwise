import { Router } from 'express'
import { z } from 'zod'
import { ROLES } from '../config/roles.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorizeRoles } from '../middleware/authorizeRoles.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { inTransaction } from '../store/mysqlStore.js'

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().email().max(254).optional(),
}).strict()

const preferencesSchema = z.object({
  defaultWarehouse: z.string().trim().max(120).optional(),
  language: z.enum(['en-US', 'en-GB']).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  dateFormat: z.enum(['MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD']).optional(),
  lowStock: z.boolean().optional(),
  orderUpdates: z.boolean().optional(),
  deliveryDelays: z.boolean().optional(),
  weeklyDigest: z.boolean().optional(),
}).strict()

const businessSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  industry: z.string().trim().min(1).max(80).optional(),
  email: z.union([z.string().email().max(254), z.literal('')]).optional(),
  country: z.string().trim().min(1).max(80).optional(),
  currency: z.enum(['USD', 'EUR', 'GBP']).optional(),
}).strict()

const updateSettingsSchema = z.object({
  profile: profileSchema.optional(),
  preferences: preferencesSchema.optional(),
  business: businessSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one settings section is required.')

async function loadSettings(pool, userId) {
  const [[profiles], [preferenceRows], [businessRows]] = await Promise.all([
    pool.execute('SELECT id, full_name AS fullName, email FROM users WHERE id = ? LIMIT 1', [userId]),
    pool.execute(
      `SELECT w.name AS defaultWarehouse, us.language, us.timezone, us.date_format AS dateFormat,
              us.low_stock AS lowStock, us.order_updates AS orderUpdates,
              us.delivery_delays AS deliveryDelays, us.weekly_digest AS weeklyDigest
       FROM user_settings us LEFT JOIN warehouses w ON w.id = us.default_warehouse_id
       WHERE us.user_id = ? LIMIT 1`,
      [userId],
    ),
    pool.execute('SELECT name, industry, email, country, currency FROM business_settings WHERE id = 1 LIMIT 1'),
  ])
  const profile = profiles[0]
  if (!profile) throw new HttpError(401, 'INVALID_SESSION', 'The user session is no longer active.')
  const preferences = preferenceRows[0] || {
    defaultWarehouse: '',
    language: 'en-US',
    timezone: 'America/Los_Angeles',
    dateFormat: 'MM/DD/YYYY',
    lowStock: 1,
    orderUpdates: 1,
    deliveryDelays: 1,
    weeklyDigest: 0,
  }
  const business = businessRows[0]
  if (!business) throw new Error('Business settings are missing. Apply backend/migrations/001_phase4_settings_and_order_compatibility.sql.')
  return {
    profile: { fullName: profile.fullName, email: profile.email },
    preferences: {
      defaultWarehouse: preferences.defaultWarehouse || '',
      language: preferences.language,
      timezone: preferences.timezone,
      dateFormat: preferences.dateFormat,
      lowStock: Boolean(preferences.lowStock),
      orderUpdates: Boolean(preferences.orderUpdates),
      deliveryDelays: Boolean(preferences.deliveryDelays),
      weeklyDigest: Boolean(preferences.weeklyDigest),
    },
    business: {
      name: business.name,
      industry: business.industry,
      email: business.email || '',
      country: business.country,
      currency: business.currency,
    },
  }
}

export function createSettingsRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', async (req, res) => {
    res.json({ data: { settings: await loadSettings(store, req.user.id) } })
  })

  router.patch('/', validateRequest(updateSettingsSchema), async (req, res) => {
    const values = req.validated.body
    const canEditBusiness = [ROLES.ADMIN, ROLES.MANAGER].includes(req.user.role)
    if (values.business && !canEditBusiness) {
      const [[currentRows]] = await store.execute(
        'SELECT name, industry, email, country, currency FROM business_settings WHERE id = 1 LIMIT 1',
      )
      const fieldMap = { name: 'name', industry: 'industry', email: 'email', country: 'country', currency: 'currency' }
      const changed = Object.entries(values.business).some(([key, value]) => {
        const normalized = key === 'email' && value === '' ? null : value
        return normalized !== currentRows[key]
      })
      if (changed) throw new HttpError(403, 'FORBIDDEN', 'Only Admins and Managers may update business settings.')
    }

    let defaultWarehouseId
    if (values.preferences?.defaultWarehouse) {
      const [warehouses] = await store.execute('SELECT id FROM warehouses WHERE name = ? LIMIT 1', [values.preferences.defaultWarehouse])
      if (!warehouses.length) throw new HttpError(400, 'WAREHOUSE_NOT_FOUND', 'The selected default warehouse does not exist.')
      defaultWarehouseId = warehouses[0].id
    } else if (values.preferences?.defaultWarehouse !== undefined) {
      defaultWarehouseId = null
    }

    const profileFields = []
    const profileParams = []
    if (values.profile?.fullName !== undefined) {
      profileFields.push('full_name = ?')
      profileParams.push(values.profile.fullName)
    }
    if (values.profile?.email !== undefined) {
      const normalizedEmail = values.profile.email.trim().toLowerCase()
      const [duplicates] = await store.execute(
        'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1',
        [normalizedEmail, req.user.id],
      )
      if (duplicates.length) throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'A user with this email already exists.')
      profileFields.push('email = ?')
      profileParams.push(normalizedEmail)
    }

    const preferenceMap = {
      defaultWarehouse: 'default_warehouse_id',
      language: 'language',
      timezone: 'timezone',
      dateFormat: 'date_format',
      lowStock: 'low_stock',
      orderUpdates: 'order_updates',
      deliveryDelays: 'delivery_delays',
      weeklyDigest: 'weekly_digest',
    }
    const preferenceFields = []
    const preferenceValues = []
    for (const [key, column] of Object.entries(preferenceMap)) {
      if (values.preferences?.[key] !== undefined) {
        preferenceFields.push(column)
        preferenceValues.push(key === 'defaultWarehouse' ? defaultWarehouseId : values.preferences[key])
      }
    }
    const businessFields = []
    const businessValues = []
    const businessMap = { name: 'name', industry: 'industry', email: 'email', country: 'country', currency: 'currency' }
    if (values.business && canEditBusiness) {
      for (const [key, column] of Object.entries(businessMap)) {
        if (values.business[key] !== undefined) {
          businessFields.push(`${column} = ?`)
          businessValues.push(key === 'email' && values.business[key] === '' ? null : values.business[key])
        }
      }
    }

    try {
      await inTransaction(store, async (connection) => {
        if (profileFields.length) {
          profileParams.push(req.user.id)
          await connection.execute(`UPDATE users SET ${profileFields.join(', ')} WHERE id = ?`, profileParams)
        }
        if (preferenceFields.length) {
          const columns = ['user_id', ...preferenceFields]
          const updateSql = preferenceFields.map((column) => `${column} = VALUES(${column})`).join(', ')
          await connection.execute(
            `INSERT INTO user_settings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
             ON DUPLICATE KEY UPDATE ${updateSql}`,
            [req.user.id, ...preferenceValues],
          )
        }
        if (businessFields.length) {
          await connection.execute(`UPDATE business_settings SET ${businessFields.join(', ')} WHERE id = 1`, businessValues)
        }
      })
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'A user with this email already exists.')
      throw error
    }

    res.json({ data: { settings: await loadSettings(store, req.user.id) } })
  })

  return router
}
