import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { HttpError } from './utils/HttpError.js'
import { errorHandler } from './middleware/errorHandler.js'
import { notFound } from './middleware/notFound.js'
import { createAuthRouter } from './routes/auth.routes.js'
import { createInventoryRouter } from './routes/inventory.routes.js'
import { createNotificationsRouter } from './routes/notifications.routes.js'
import { createProductsRouter } from './routes/products.routes.js'
import { createPurchaseOrdersRouter } from './routes/purchaseOrders.routes.js'
import { createReportsRouter } from './routes/reports.routes.js'
import { createSalesRouter } from './routes/sales.routes.js'
import { createSettingsRouter } from './routes/settings.routes.js'
import { createSuppliersRouter } from './routes/suppliers.routes.js'
import { createUsersRouter } from './routes/users.routes.js'
import { createWarehousesRouter } from './routes/warehouses.routes.js'

const openApiSpec = JSON.parse(readFileSync(fileURLToPath(new URL('../openapi.json', import.meta.url)), 'utf8'))

export function createApp({ store, config }) {
  if (!store || !config) throw new Error('createApp requires a store and parsed environment config.')

  const app = express()
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    req.id = randomUUID()
    res.setHeader('X-Request-Id', req.id)
    next()
  })
  app.use(helmet())
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, true)
        return
      }
      callback(new HttpError(403, 'ORIGIN_NOT_ALLOWED', 'This origin is not allowed by the API CORS policy.'))
    },
  }))
  app.use(express.json({ limit: '1mb' }))

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(req, res, next) {
      next(new HttpError(429, 'LOGIN_RATE_LIMITED', 'Too many login attempts. Try again later.'))
    },
  })

  app.get('/api/v1/health', (req, res) => {
    res.json({ data: { status: 'ok', service: 'stockwise-api', timestamp: new Date().toISOString() } })
  })
  app.get('/api/v1/openapi.json', (req, res) => res.json(openApiSpec))
  app.post('/api/v1/auth/login', loginLimiter)
  app.use('/api/v1/auth', createAuthRouter({ store, config }))
  app.use('/api/v1/users', createUsersRouter({ store, config }))
  app.use('/api/v1/products', createProductsRouter({ store, config }))
  app.use('/api/v1/inventory', createInventoryRouter({ store, config }))
  app.use('/api/v1/suppliers', createSuppliersRouter({ store, config }))
  app.use('/api/v1/purchase-orders', createPurchaseOrdersRouter({ store, config }))
  app.use('/api/v1/warehouses', createWarehousesRouter({ store, config }))
  app.use('/api/v1/sales-orders', createSalesRouter({ store, config }))
  app.use('/api/v1/settings', createSettingsRouter({ store, config }))
  app.use('/api/v1/reports', createReportsRouter({ store, config }))
  app.use('/api/v1/notifications', createNotificationsRouter({ store, config }))
  app.use(notFound)
  app.use(errorHandler)
  return app
}
