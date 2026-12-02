import bcrypt from 'bcryptjs'
import mysql from 'mysql2/promise'
import { ROLES } from '../config/roles.js'

export function createPool(config) {
  return mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    waitForConnections: true,
    connectionLimit: config.DB_CONNECTION_LIMIT,
    queueLimit: 0,
    decimalNumbers: true,
    dateStrings: true,
    charset: 'utf8mb4',
  })
}

export async function inTransaction(pool, operation) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await operation(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function bootstrapAdmin(pool, { ADMIN_EMAIL, ADMIN_PASSWORD, BCRYPT_ROUNDS }) {
  return inTransaction(pool, async (connection) => {
    const [admins] = await connection.execute(
      `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.name = ? LIMIT 1 FOR UPDATE`,
      [ROLES.ADMIN],
    )
    if (admins.length) return false

    const [roles] = await connection.execute('SELECT id FROM roles WHERE name = ? LIMIT 1', [ROLES.ADMIN])
    if (!roles.length) throw new Error('The Admin role is missing. Run database/schema.sql and database/seed.sql first.')
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, BCRYPT_ROUNDS)
    await connection.execute(
      'INSERT INTO users (role_id, email, password_hash, full_name, active) VALUES (?, ?, ?, ?, TRUE)',
      [roles[0].id, ADMIN_EMAIL.trim().toLowerCase(), passwordHash, 'StockWise Administrator'],
    )
    return true
  })
}

export async function verifyDatabase(pool) {
  await pool.query('SELECT 1')
  await pool.query('SELECT id FROM roles LIMIT 0')
  await pool.query('SELECT user_id FROM user_settings LIMIT 0')
  await pool.query('SELECT id FROM business_settings LIMIT 0')
  await pool.query('SELECT api_item_count, api_total FROM purchase_orders LIMIT 0')
  await pool.query('SELECT manager_name FROM warehouses LIMIT 0')
}

export async function getUserById(pool, id) {
  const [rows] = await pool.execute(
    `SELECT u.id, u.email, u.password_hash AS passwordHash, u.full_name AS fullName,
            r.name AS role, u.active, u.token_version AS tokenVersion, u.created_at AS createdAt
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? LIMIT 1`,
    [id],
  )
  if (!rows[0]) return null
  rows[0].id = Number(rows[0].id)
  rows[0].tokenVersion = Number(rows[0].tokenVersion)
  rows[0].active = Boolean(rows[0].active)
  return rows[0]
}

export async function listProducts(pool) {
  const [rows] = await pool.query(
    `SELECT p.id, p.name, p.sku, c.name AS category, w.name AS warehouse,
            (i.quantity_on_hand - i.quantity_reserved) AS quantity, p.reorder_level AS reorderLevel,
            p.unit_price AS price
     FROM products p
     JOIN categories c ON c.id = p.category_id
     JOIN inventory i ON i.product_id = p.id
     JOIN warehouses w ON w.id = i.warehouse_id
     WHERE p.active = TRUE ORDER BY p.id, w.id`,
  )
  return rows.map((row) => ({
    ...row,
    status: row.quantity === 0 ? 'Out of stock' : row.quantity <= row.reorderLevel ? 'Low stock' : 'In stock',
  }))
}

export async function listSuppliers(pool) {
  const [rows] = await pool.query(
    `SELECT s.id, s.name, s.contact_name AS contact, s.email, s.phone, s.location, s.status,
            COUNT(DISTINCT sp.product_id) AS products
     FROM suppliers s LEFT JOIN supplier_products sp ON sp.supplier_id = s.id
     GROUP BY s.id ORDER BY s.id`,
  )
  return rows
}

export async function listWarehouses(pool) {
  const [rows] = await pool.query(
    `SELECT w.id, w.name, w.code, w.location, w.capacity_units AS capacity,
            COALESCE(SUM(i.quantity_on_hand), 0) AS used,
            COUNT(DISTINCT CASE WHEN i.quantity_on_hand > 0 THEN i.product_id END) AS products,
            COALESCE(w.manager_name, u.full_name, '') AS manager
     FROM warehouses w LEFT JOIN inventory i ON i.warehouse_id = w.id
     LEFT JOIN users u ON u.id = w.manager_user_id
     GROUP BY w.id, u.full_name ORDER BY w.id`,
  )
  return rows
}

export async function listPurchaseOrders(pool) {
  const [rows] = await pool.query(
    `SELECT po.id, po.order_number AS number, s.name AS supplier, po.order_date AS orderDate,
            po.expected_delivery_date AS expected, po.status,
            COALESCE(po.api_item_count, COUNT(poi.id)) AS items,
            COALESCE(po.api_total, SUM(poi.line_total), 0) AS total
     FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
     LEFT JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
     GROUP BY po.id, s.name ORDER BY po.id DESC`,
  )
  for (const order of rows) {
    const [lineItems] = await pool.execute(
      `SELECT poi.product_id AS productId, p.sku, p.name,
              poi.warehouse_id AS warehouseId, w.name AS warehouse,
              poi.quantity_ordered AS quantity, poi.quantity_received AS quantityReceived,
              poi.unit_cost AS unitCost, poi.line_total AS lineTotal
       FROM purchase_order_items poi
       JOIN products p ON p.id = poi.product_id
       JOIN warehouses w ON w.id = poi.warehouse_id
       WHERE poi.purchase_order_id = ? ORDER BY poi.id`,
      [order.id],
    )
    order.lineItems = lineItems
    if (lineItems.length) {
      order.items = lineItems.length
      order.total = Math.round(lineItems.reduce((sum, item) => sum + Number(item.lineTotal), 0) * 100) / 100
    }
  }
  return rows
}

export async function listSalesOrders(pool) {
  const [orders] = await pool.query(
    `SELECT id, order_number AS \`order\`, customer_name AS customer,
            order_date AS date, status
     FROM sales_orders ORDER BY id DESC`,
  )
  for (const order of orders) {
    const [lines] = await pool.execute(
      `SELECT soi.product_id AS productId, p.sku, p.name, w.name AS warehouse,
              soi.quantity, soi.unit_price AS unitPrice
       FROM sales_order_items soi JOIN products p ON p.id = soi.product_id
       JOIN warehouses w ON w.id = soi.warehouse_id WHERE soi.sales_order_id = ? ORDER BY soi.id`,
      [order.id],
    )
    order.lineItems = lines
    order.items = lines.length
    order.products = lines.map((line) => line.name).join(', ')
    order.quantity = lines.reduce((sum, line) => sum + line.quantity, 0)
    order.total = Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) * 100) / 100
  }
  return orders
}

export async function listStockMovements(pool) {
  const [rows] = await pool.query(
    `SELECT sm.id, sm.product_id AS productId, p.sku, p.name AS productName,
            w.name AS warehouse, IF(sm.quantity_delta > 0, 'inbound', 'outbound') AS direction,
            ABS(sm.quantity_delta) AS quantity, sm.reason, sm.user_id AS userId,
            sm.created_at AS date, sm.movement_type AS movementType
     FROM stock_movements sm JOIN products p ON p.id = sm.product_id
     JOIN warehouses w ON w.id = sm.warehouse_id ORDER BY sm.created_at DESC, sm.id DESC`,
  )
  return rows
}

export async function listNotifications(pool, userId) {
  const [rows] = await pool.execute(
    `SELECT n.id, n.title, n.body AS text, n.kind, n.created_at AS time,
            EXISTS(SELECT 1 FROM notification_reads nr
                   WHERE nr.notification_id = n.id AND nr.user_id = ?) AS \`read\`
     FROM notifications n ORDER BY n.created_at DESC, n.id DESC`,
    [userId],
  )
  return rows.map((row) => ({ ...row, read: Boolean(row.read) }))
}

export async function listUsers(pool) {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.full_name AS fullName, r.name AS role, u.active,
            u.token_version AS tokenVersion, u.created_at AS createdAt
     FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.id`,
  )
  return rows.map((row) => ({
    ...row,
    id: Number(row.id),
    tokenVersion: Number(row.tokenVersion),
    active: Boolean(row.active),
  }))
}
