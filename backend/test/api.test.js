import { beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { bootstrapAdmin, inTransaction, listProducts, listSalesOrders, listSuppliers } from '../src/store/mysqlStore.js'

const config = {
  NODE_ENV: 'test',
  PORT: 4000,
  CORS_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: 'test-secret-that-is-long-enough-to-satisfy-the-32-character-minimum',
  JWT_EXPIRES_IN: '1h',
  BCRYPT_ROUNDS: 10,
  ADMIN_EMAIL: 'admin@stockwise.local',
  ADMIN_PASSWORD: 'StockWiseTest!Password2025',
  corsOrigins: ['http://localhost:5173'],
}

describe('MySQL persistence helpers', () => {
  it('commits successful transaction work and always releases the connection', async () => {
    const calls = []
    const connection = {
      async beginTransaction() { calls.push('begin') },
      async commit() { calls.push('commit') },
      async rollback() { calls.push('rollback') },
      release() { calls.push('release') },
    }
    const result = await inTransaction({ async getConnection() { return connection } }, async () => 'saved')
    assert.equal(result, 'saved')
    assert.deepEqual(calls, ['begin', 'commit', 'release'])
  })

  it('rolls back failed transaction work and releases the connection', async () => {
    const calls = []
    const error = new Error('injected failure')
    const connection = {
      async beginTransaction() { calls.push('begin') },
      async commit() { calls.push('commit') },
      async rollback() { calls.push('rollback') },
      release() { calls.push('release') },
    }
    await assert.rejects(
      inTransaction({ async getConnection() { return connection } }, async () => { throw error }),
      error,
    )
    assert.deepEqual(calls, ['begin', 'rollback', 'release'])
  })

  it('bootstraps a bcrypt-hashed admin only when no Admin exists', async () => {
    let inserted
    const connection = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async execute(sql) {
        if (sql.includes('SELECT u.id FROM users')) return [[{ id: 2 }], []]
        if (sql.includes('SELECT id FROM roles')) return [[{ id: 1 }], []]
        if (sql.includes('INSERT INTO users')) {
          inserted = true
          return [{ insertId: 3 }, []]
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      },
    }
    const created = await bootstrapAdmin({ async getConnection() { return connection } }, config)
    assert.equal(created, false)
    assert.equal(inserted, undefined)

    const insertCalls = []
    const emptyConnection = {
      ...connection,
      async execute(sql, params) {
        if (sql.includes('SELECT u.id FROM users')) return [[], []]
        if (sql.includes('SELECT id FROM roles')) return [[{ id: 1 }], []]
        if (sql.includes('INSERT INTO users')) {
          insertCalls.push(params)
          return [{ insertId: 4 }, []]
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      },
    }
    assert.equal(await bootstrapAdmin({ async getConnection() { return emptyConnection } }, config), true)
    assert.equal(insertCalls.length, 1)
    assert.equal(insertCalls[0][1], config.ADMIN_EMAIL)
    assert.equal(await bcrypt.compare(config.ADMIN_PASSWORD, insertCalls[0][2]), true)
  })

  it('maps database inventory and sales query rows to REST response fields', async () => {
    const inventoryPool = {
      async query(sql) {
        assert.match(sql, /quantity_on_hand - i\.quantity_reserved/)
        return [[{
          id: 4, name: 'Test Product', sku: 'T-1', category: 'Test',
          warehouse: 'North', quantity: 3, reorderLevel: 3, price: 4.5,
        }], []]
      },
    }
    const products = await listProducts(inventoryPool)
    assert.equal(products[0].status, 'Low stock')

    const suppliers = await listSuppliers({
      async query(sql) {
        assert.match(sql, /COUNT\(DISTINCT sp\.product_id\)/)
        assert.doesNotMatch(sql, /api_product_count/)
        return [[{ id: 2, name: 'Supplier', products: 3 }], []]
      },
    })
    assert.equal(suppliers[0].products, 3)

    const salesPool = {
      async query() {
        return [[{ id: 8, order: 'SO-2026-0001', customer: 'Buyer', date: '2026-01-02', status: 'Processing' }], []]
      },
      async execute(sql) {
        assert.match(sql, /sales_order_items/)
        return [[
          { productId: 4, sku: 'T-1', name: 'Test Product', warehouse: 'North', quantity: 2, unitPrice: 4.5 },
        ], []]
      },
    }
    const [order] = await listSalesOrders(salesPool)
    assert.equal(order.quantity, 2)
    assert.equal(order.total, 9)
    assert.equal(order.products, 'Test Product')
  })
})

const seededUser = {
  id: 7,
  email: 'staff@stockwise.local',
  fullName: 'Demo Staff',
  role: 'Staff',
  active: true,
  tokenVersion: 0,
  createdAt: '2026-01-01 00:00:00',
  passwordHash: '$2b$10$placeholder',
}

function createSettingsPool() {
  const state = {
    user: { ...seededUser },
    preferences: null,
    business: {
      name: 'StockWise', industry: 'Retail & distribution', email: null,
      country: 'United States', currency: 'USD',
    },
    transactionCount: 0,
  }
  const execute = async (sql, params = []) => {
    if (sql.includes('FROM users u JOIN roles r')) {
      return [[{
        id: state.user.id,
        email: state.user.email,
        passwordHash: state.user.passwordHash,
        fullName: state.user.fullName,
        role: state.user.role,
        active: state.user.active,
        tokenVersion: state.user.tokenVersion,
        createdAt: state.user.createdAt,
      }], []]
    }
    if (sql.includes('SELECT id, full_name AS fullName, email FROM users')) {
      return [[{ id: state.user.id, fullName: state.user.fullName, email: state.user.email }], []]
    }
    if (sql.includes('FROM user_settings')) {
      return [state.preferences ? [{ ...state.preferences }] : [], []]
    }
    if (sql.includes('FROM business_settings')) return [[{ ...state.business }], []]
    if (sql.includes('SELECT id FROM users WHERE email')) return [[], []]
    if (sql.startsWith('UPDATE users SET')) {
      if (sql.includes('full_name = ?')) state.user.fullName = params[0]
      if (sql.includes('email = ?')) state.user.email = params[0]
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('INSERT INTO user_settings')) {
      const columns = sql.match(/user_settings \(([^)]+)\)/)[1].split(',').map((column) => column.trim())
      const values = Object.fromEntries(columns.map((column, index) => [column, params[index]]))
      const aliases = {
        user_id: 'userId', default_warehouse_id: 'defaultWarehouseId', language: 'language',
        timezone: 'timezone', date_format: 'dateFormat', low_stock: 'lowStock',
        order_updates: 'orderUpdates', delivery_delays: 'deliveryDelays', weekly_digest: 'weeklyDigest',
      }
      state.preferences = { ...(state.preferences || {}), ...Object.fromEntries(Object.entries(values).map(([key, value]) => [aliases[key] || key, value])) }
      return [{ affectedRows: 1 }, []]
    }
    if (sql.startsWith('UPDATE business_settings')) {
      const columns = sql.match(/SET (.+) WHERE/)[1].split(', ')
      columns.forEach((column, index) => {
        const key = column.split(' = ')[0]
        state.business[key] = params[index]
      })
      return [{ affectedRows: 1 }, []]
    }
    throw new Error(`Unexpected injected-pool SQL: ${sql}`)
  }
  return {
    state,
    execute,
    async query(sql, params) { return execute(sql, params) },
    async getConnection() {
      return {
        execute,
        async beginTransaction() { state.transactionCount += 1 },
        async commit() {},
        async rollback() {},
        release() {},
      }
    },
  }
}

describe('settings API with an injected pool', () => {
  let app
  let pool
  let token

  beforeEach(() => {
    pool = createSettingsPool()
    pool.dummyPasswordHash = '$2b$10$not-used-in-these-settings-tests'
    app = createApp({ store: pool, config })
    token = jwt.sign(
      { role: 'Staff', tokenVersion: 0 },
      config.JWT_SECRET,
      { algorithm: 'HS256', subject: String(seededUser.id), expiresIn: '1h' },
    )
  })

  it('returns stable settings sections and saves personal settings without revoking the active token', async () => {
    const before = await request(app).get('/api/v1/settings').set('Authorization', `Bearer ${token}`)
    assert.equal(before.status, 200)
    assert.deepEqual(Object.keys(before.body.data.settings).sort(), ['business', 'preferences', 'profile'])

    const response = await request(app).patch('/api/v1/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        profile: { fullName: 'Updated Staff' },
        preferences: {
          defaultWarehouse: '',
          language: 'en-GB',
          timezone: 'America/Chicago',
          dateFormat: 'YYYY-MM-DD',
          lowStock: false,
          orderUpdates: true,
          deliveryDelays: false,
          weeklyDigest: true,
        },
        business: {
          name: 'StockWise',
          industry: 'Retail & distribution',
          email: '',
          country: 'United States',
          currency: 'USD',
        },
      })
    assert.equal(response.status, 200)
    assert.equal(response.body.data.settings.profile.fullName, 'Updated Staff')
    assert.equal(response.body.data.settings.preferences.language, 'en-GB')
    assert.equal(response.body.data.settings.preferences.lowStock, false)
    assert.equal(response.body.data.settings.business.email, '')

    const stillValid = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)
    assert.equal(stillValid.status, 200)
    assert.equal(stillValid.body.data.user.fullName, 'Updated Staff')
    assert.equal(pool.state.transactionCount, 1)
  })

  it('rejects business identity changes from Staff', async () => {
    const response = await request(app).patch('/api/v1/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ business: { name: 'Changed Company' } })
    assert.equal(response.status, 403)
    assert.equal(response.body.error.code, 'FORBIDDEN')
    assert.equal(pool.state.business.name, 'StockWise')
    assert.equal(pool.state.transactionCount, 0)
  })
})

describe('sales analytics', () => {
  it('excludes cancelled orders from revenue and product-performance totals', async () => {
    const reportPool = {
      async execute(sql, params = []) {
        if (sql.includes('FROM users u JOIN roles r')) {
          return [[{
            id: seededUser.id, email: seededUser.email, passwordHash: seededUser.passwordHash,
            fullName: seededUser.fullName, role: seededUser.role, active: true,
            tokenVersion: 0, createdAt: seededUser.createdAt,
          }], []]
        }
        if (sql.includes('FROM sales_order_items')) {
          const cancelled = Number(params[0]) === 1
          return [[{
            productId: 9, sku: 'AN-1', name: 'Analytics Item', warehouse: 'North',
            quantity: cancelled ? 10 : 1, unitPrice: cancelled ? 100 : 5,
          }], []]
        }
        throw new Error(`Unexpected SQL: ${sql}`)
      },
      async query(sql) {
        assert.match(sql, /FROM sales_orders/)
        return [[
          { id: 1, order: 'SO-2026-0001', customer: 'Cancelled Buyer', date: '2026-01-01', status: 'Cancelled' },
          { id: 2, order: 'SO-2026-0002', customer: 'Active Buyer', date: '2026-01-02', status: 'Shipped' },
        ], []]
      },
    }
    const app = createApp({ store: reportPool, config })
    const token = jwt.sign(
      { role: 'Staff', tokenVersion: 0 },
      config.JWT_SECRET,
      { algorithm: 'HS256', subject: String(seededUser.id), expiresIn: '1h' },
    )
    const trends = await request(app).get('/api/v1/reports/sales-trends')
      .set('Authorization', `Bearer ${token}`)
    assert.equal(trends.status, 200)
    assert.equal(trends.body.data.totalRevenue, 5)
    assert.equal(trends.body.data.orderCount, 1)

    const performance = await request(app).get('/api/v1/reports/product-performance')
      .set('Authorization', `Bearer ${token}`)
    assert.equal(performance.status, 200)
    assert.equal(performance.body.data[0].unitsSold, 1)
    assert.equal(performance.body.data[0].revenue, 5)
  })
})

describe('purchase-order receipt workflow', () => {
  it('derives line summaries and receives inventory once transactionally', async () => {
    const state = { order: null, lines: [], inventoryQuantity: 0, receiptMovements: 0 }
    const user = { ...seededUser, role: 'Manager' }
    const rowsForOrder = () => state.order ? [{
      id: state.order.id,
      number: state.order.number,
      supplier: 'Test Supplier',
      orderDate: '2026-02-01',
      expected: '2026-02-10',
      status: state.order.status,
      items: null,
      total: null,
    }] : []
    const execute = async (sql, params = []) => {
      if (sql.includes('FROM users u JOIN roles r')) {
        return [[{
          id: user.id, email: user.email, passwordHash: user.passwordHash, fullName: user.fullName,
          role: user.role, active: true, tokenVersion: 0, createdAt: user.createdAt,
        }], []]
      }
      if (sql.includes('FROM suppliers WHERE LOWER(name)')) return [[{ id: 2, name: 'Test Supplier', status: 'Active' }], []]
      if (sql.includes('FROM purchase_order_items poi') && sql.includes('JOIN products p')) {
        return [state.lines.map((line) => ({
          productId: line.productId, sku: 'PO-ITEM', name: 'Receipt Item',
          warehouseId: line.warehouseId, warehouse: 'Test Warehouse',
          quantity: line.quantity, quantityReceived: line.quantityReceived,
          unitCost: line.unitCost, lineTotal: line.quantity * line.unitCost,
        })), []]
      }
      if (sql.includes('FROM purchase_order_items poi WHERE')) {
        return [state.lines.map((line) => ({
          productId: line.productId, warehouseId: line.warehouseId,
          ordered: line.quantity, received: line.quantityReceived,
        })), []]
      }
      if (sql.startsWith('SELECT id FROM products')) return [[{ id: params[0] }], []]
      if (sql.startsWith('SELECT id FROM warehouses')) return [[{ id: params[0] }], []]
      if (sql.includes('SELECT id, order_number AS number, status FROM purchase_orders')) {
        return state.order ? [[{ id: state.order.id, number: state.order.number, status: state.order.status }], []] : [[], []]
      }
      if (sql.includes('SELECT status FROM purchase_orders')) return [[{ status: state.order.status }], []]
      if (sql.startsWith('INSERT INTO purchase_orders')) {
        state.order = { id: 42, number: params[0], status: params[2] }
        return [{ insertId: state.order.id }, []]
      }
      if (sql.startsWith('INSERT INTO purchase_order_items')) {
        state.lines.push({
          productId: params[1], warehouseId: params[2], quantity: params[3],
          unitCost: params[4], quantityReceived: 0,
        })
        return [{ insertId: state.lines.length }, []]
      }
      if (sql.startsWith('INSERT INTO inventory')) {
        state.inventoryQuantity += params[2]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('UPDATE purchase_order_items SET quantity_received')) {
        const line = state.lines.find((item) => item.productId === params[1] && item.warehouseId === params[2])
        line.quantityReceived = line.quantity
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('INSERT INTO stock_movements')) {
        state.receiptMovements += 1
        return [{ insertId: state.receiptMovements }, []]
      }
      if (sql.startsWith('UPDATE purchase_orders SET status')) {
        state.order.status = params[0]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('SELECT order_number FROM purchase_orders')) return [[], []]
      throw new Error(`Unexpected injected-pool SQL: ${sql}`)
    }
    const pool = {
      execute,
      async query(sql) {
        assert.match(sql, /FROM purchase_orders/)
        return [rowsForOrder(), []]
      },
      async getConnection() {
        return {
          execute,
          async beginTransaction() {},
          async commit() {},
          async rollback() {},
          release() {},
        }
      },
    }
    const app = createApp({ store: pool, config })
    const token = jwt.sign(
      { role: 'Manager', tokenVersion: 0 },
      config.JWT_SECRET,
      { algorithm: 'HS256', subject: String(user.id), expiresIn: '1h' },
    )
    const authHeader = `Bearer ${token}`
    const created = await request(app).post('/api/v1/purchase-orders').set('Authorization', authHeader).send({
      supplier: 'Test Supplier',
      orderDate: '2026-02-01',
      expected: '2026-02-10',
      lineItems: [{ productId: 5, warehouseId: 6, quantity: 3, unitCost: 4.25 }],
    })
    assert.equal(created.status, 201)
    assert.equal(created.body.data.items, 1)
    assert.equal(created.body.data.total, 12.75)
    assert.equal(created.body.data.lineItems[0].quantity, 3)

    for (const status of ['Pending', 'Approved', 'Ordered', 'Received']) {
      const response = await request(app).patch(`/api/v1/purchase-orders/42/status`)
        .set('Authorization', authHeader).send({ status })
      assert.equal(response.status, 200)
    }
    const repeated = await request(app).patch('/api/v1/purchase-orders/42/status')
      .set('Authorization', authHeader).send({ status: 'Received' })
    assert.equal(repeated.status, 200)
    assert.equal(state.inventoryQuantity, 3)
    assert.equal(state.receiptMovements, 1)
  })
})

describe('sales inventory transaction workflow', () => {
  it('reserves stock on order creation and releases it on cancellation', async () => {
    const state = {
      order: null,
      line: null,
      onHand: 10,
      reserved: 0,
      movementTypes: [],
    }
    const execute = async (sql, params = []) => {
      if (sql.includes('FROM users u JOIN roles r')) {
        return [[{
          id: seededUser.id, email: seededUser.email, passwordHash: seededUser.passwordHash,
          fullName: seededUser.fullName, role: 'Staff', active: true,
          tokenVersion: 0, createdAt: seededUser.createdAt,
        }], []]
      }
      if (sql.includes('FROM products p WHERE p.id')) {
        return [[{ id: 5, name: 'Reserve Item', sku: 'RS-5', unitPrice: 3, reorderLevel: 20 }], []]
      }
      if (sql.includes('FROM inventory i JOIN warehouses')) {
        return [[{ warehouseId: 2, warehouse: 'North', onHand: state.onHand, reserved: state.reserved }], []]
      }
      if (sql.startsWith('SELECT order_number FROM sales_orders')) return [[], []]
      if (sql.startsWith('INSERT INTO sales_orders')) {
        state.order = { id: 55, number: params[0], customer: params[1], date: params[2], status: 'Processing' }
        return [{ insertId: state.order.id }, []]
      }
      if (sql.startsWith('INSERT INTO sales_order_items')) {
        state.line = { productId: params[1], warehouseId: params[2], quantity: params[3], unitPrice: params[4] }
        return [{ insertId: 1 }, []]
      }
      if (sql.startsWith('UPDATE inventory SET quantity_reserved = quantity_reserved +')) {
        state.reserved += params[0]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes('FROM sales_order_items soi') && sql.includes('JOIN inventory i')) {
        return [[{
          ...state.line, name: 'Reserve Item', reorderLevel: 20,
          onHand: state.onHand, reserved: state.reserved, warehouse: 'North',
        }], []]
      }
      if (sql.includes('FROM sales_order_items soi')) {
        return [[{
          ...state.line, sku: 'RS-5', name: 'Reserve Item', warehouse: 'North',
        }], []]
      }
      if (sql.startsWith('UPDATE inventory SET quantity_reserved = quantity_reserved -')) {
        state.reserved -= params[0]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('INSERT INTO stock_movements')) {
        const type = sql.includes("'Reservation release'") ? 'Reservation release' : 'Reservation'
        state.movementTypes.push(type)
        return [{ insertId: state.movementTypes.length }, []]
      }
      if (sql.startsWith('SELECT id, order_number AS number, status FROM sales_orders')) {
        return state.order ? [[{ id: state.order.id, number: state.order.number, status: state.order.status }], []] : [[], []]
      }
      if (sql.startsWith('UPDATE sales_orders SET status')) {
        state.order.status = params[0]
        return [{ affectedRows: 1 }, []]
      }
      throw new Error(`Unexpected injected-pool SQL: ${sql}`)
    }
    const pool = {
      execute,
      async query(sql) {
        assert.match(sql, /FROM sales_orders/)
        return [state.order ? [{
          id: state.order.id, order: state.order.number, customer: state.order.customer,
          date: state.order.date, status: state.order.status,
        }] : [], []]
      },
      async getConnection() {
        return {
          execute,
          async beginTransaction() {},
          async commit() {},
          async rollback() {},
          release() {},
        }
      },
    }
    const app = createApp({ store: pool, config })
    const token = jwt.sign(
      { role: 'Staff', tokenVersion: 0 },
      config.JWT_SECRET,
      { algorithm: 'HS256', subject: String(seededUser.id), expiresIn: '1h' },
    )
    const authHeader = `Bearer ${token}`
    const created = await request(app).post('/api/v1/sales-orders').set('Authorization', authHeader).send({
      customer: 'Inventory Buyer',
      items: [{ productId: 5, quantity: 2 }],
    })
    assert.equal(created.status, 201)
    assert.equal(created.body.data.total, 6)
    assert.equal(state.reserved, 2)
    assert.deepEqual(state.movementTypes, ['Reservation'])

    const cancelled = await request(app).patch(`/api/v1/sales-orders/${state.order.id}/status`)
      .set('Authorization', authHeader).send({ status: 'Cancelled' })
    assert.equal(cancelled.status, 200)
    assert.equal(state.reserved, 0)
    assert.deepEqual(state.movementTypes, ['Reservation', 'Reservation release'])
  })
})

describe('inventory adjustment transaction workflow', () => {
  it('updates stock and movement history together and rejects negative availability', async () => {
    const state = { onHand: 10, reserved: 0, movementCount: 0, rollbackCount: 0 }
    const execute = async (sql, params = []) => {
      if (sql.includes('FROM users u JOIN roles r')) {
        return [[{
          id: seededUser.id, email: seededUser.email, passwordHash: seededUser.passwordHash,
          fullName: seededUser.fullName, role: 'Staff', active: true,
          tokenVersion: 0, createdAt: seededUser.createdAt,
        }], []]
      }
      if (sql.includes('FROM products p JOIN inventory i')) {
        return [[{
          id: 5, name: 'Adjust Item', sku: 'AD-5', reorderLevel: 3,
          warehouseId: 2, warehouse: 'North', onHand: state.onHand, reserved: state.reserved,
        }], []]
      }
      if (sql.startsWith('UPDATE inventory SET quantity_on_hand')) {
        state.onHand += params[0]
        return [{ affectedRows: 1 }, []]
      }
      if (sql.startsWith('INSERT INTO stock_movements')) {
        state.movementCount += 1
        return [{ insertId: state.movementCount }, []]
      }
      if (sql.startsWith('SELECT c.name AS category')) return [[{ category: 'Test', price: 2.5 }], []]
      throw new Error(`Unexpected injected-pool SQL: ${sql}`)
    }
    const pool = {
      execute,
      async getConnection() {
        return {
          execute,
          async beginTransaction() {},
          async commit() {},
          async rollback() { state.rollbackCount += 1 },
          release() {},
        }
      },
    }
    const app = createApp({ store: pool, config })
    const token = jwt.sign(
      { role: 'Staff', tokenVersion: 0 },
      config.JWT_SECRET,
      { algorithm: 'HS256', subject: String(seededUser.id), expiresIn: '1h' },
    )
    const authHeader = `Bearer ${token}`
    const adjusted = await request(app).post('/api/v1/inventory/adjustments')
      .set('Authorization', authHeader)
      .send({ productId: 5, delta: -2, reason: 'Damaged units' })
    assert.equal(adjusted.status, 201)
    assert.equal(adjusted.body.data.product.quantity, 8)
    assert.equal(state.movementCount, 1)

    const rejected = await request(app).post('/api/v1/inventory/adjustments')
      .set('Authorization', authHeader)
      .send({ productId: 5, delta: -9, reason: 'Count correction' })
    assert.equal(rejected.status, 409)
    assert.equal(rejected.body.error.code, 'INSUFFICIENT_STOCK')
    assert.equal(state.onHand, 8)
    assert.equal(state.movementCount, 1)
    assert.equal(state.rollbackCount, 1)
  })
})

describe('API route registration', () => {
  it('registers every documented route and requires authentication for business endpoints', async () => {
    const app = createApp({ store: {}, config })
    const response = await request(app).get('/api/v1/openapi.json')
    assert.equal(response.status, 200)

    const paths = response.body.paths
    assert.ok(Object.keys(paths).length >= 30)
    assert.equal((await request(app).get('/api/v1/health')).status, 200)

    for (const [path, pathItem] of Object.entries(paths)) {
      for (const method of ['get', 'post', 'patch', 'put', 'delete']) {
        if (!pathItem[method]) continue
        const route = path.replace(/\{[^}]+\}/g, '1')
        const endpoint = request(app)[method](`/api/v1${route}`)
        const expectedStatus = ['/health', '/openapi.json'].includes(path)
          ? 200
          : path === '/auth/login'
            ? 400
            : 401
        const result = path === '/auth/login'
          ? await endpoint.send({})
          : await endpoint
        assert.equal(
          result.status,
          expectedStatus,
          `${method.toUpperCase()} ${path} should be registered and enforce authentication`,
        )
      }
    }
  })
})
