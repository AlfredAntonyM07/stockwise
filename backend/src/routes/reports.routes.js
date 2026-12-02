import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { listProducts, listPurchaseOrders, listSalesOrders, listStockMovements, listSuppliers } from '../store/mysqlStore.js'

const dateRangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  path: ['to'],
  message: 'to must be on or after from.',
})

function isWithinRange(date, { from, to }) {
  const day = String(date).slice(0, 10)
  return (!from || day >= from) && (!to || day <= to)
}

function monthLabel(date) {
  return new Date(`${date.slice(0, 7)}-01T00:00:00.000Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function groupByMonth(rows, dateKey, valueKey, name) {
  const grouped = new Map()
  for (const row of rows) {
    const label = monthLabel(String(row[dateKey]).slice(0, 10))
    grouped.set(label, (grouped.get(label) || 0) + Number(row[valueKey] || 0))
  }
  return [...grouped].map(([month, value]) => ({ month, [name]: Math.round(value * 100) / 100 })).slice(-12)
}

function productPerformance(orders) {
  const totals = new Map()
  for (const order of orders) {
    for (const line of order.lineItems || []) {
      const current = totals.get(line.productId) || {
        productId: line.productId, name: line.name, sku: line.sku, unitsSold: 0, revenue: 0,
      }
      current.unitsSold += Number(line.quantity)
      current.revenue += Number(line.quantity) * Number(line.unitPrice)
      totals.set(line.productId, current)
    }
  }
  return [...totals.values()].sort((a, b) => b.unitsSold - a.unitsSold)
}

function completedSalesOrders(orders) {
  return orders.filter((order) => order.status !== 'Cancelled')
}

async function loadReportData(store) {
  const [products, stockMovements, sales, purchaseOrders, suppliers] = await Promise.all([
    listProducts(store),
    listStockMovements(store),
    listSalesOrders(store),
    listPurchaseOrders(store),
    listSuppliers(store),
  ])
  return { products, stockMovements, sales, purchaseOrders, suppliers }
}

export function createReportsRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/dashboard', async (req, res) => {
    const { products, stockMovements, sales, purchaseOrders, suppliers } = await loadReportData(store)
    const reportSales = completedSalesOrders(sales)
    const inventoryValue = products.reduce((sum, item) => sum + item.quantity * item.price, 0)
    const categoryCounts = new Map()
    const monthlyStock = new Map()
    for (const product of products) categoryCounts.set(product.category, (categoryCounts.get(product.category) || 0) + 1)
    for (const movement of stockMovements) {
      const month = monthLabel(String(movement.date).slice(0, 10))
      const totals = monthlyStock.get(month) || { month, inbound: 0, outbound: 0 }
      totals[movement.direction] += Number(movement.quantity)
      monthlyStock.set(month, totals)
    }
    const categories = [...categoryCounts].map(([category, count]) => ({
      category,
      products: count,
      percentage: products.length ? Math.round(count / products.length * 100) : 0,
    }))
    res.json({
      data: {
        kpis: {
          totalProducts: products.length,
          inventoryValue: Math.round(inventoryValue * 100) / 100,
          lowStockProducts: products.filter((item) => item.quantity > 0 && item.quantity <= item.reorderLevel).length,
          outOfStockProducts: products.filter((item) => item.quantity === 0).length,
          totalSuppliers: suppliers.length,
          pendingPurchaseOrders: purchaseOrders.filter((item) => ['Draft', 'Pending'].includes(item.status)).length,
        },
        inventoryByCategory: categories,
        monthlyStockMovement: [...monthlyStock.values()].slice(-12),
        monthlySales: groupByMonth(reportSales, 'date', 'total', 'revenue'),
        topProducts: productPerformance(reportSales).slice(0, 5),
        recentStockMovements: stockMovements.slice(0, 5),
      },
    })
  })

  router.get('/inventory-valuation', validateRequest(dateRangeSchema, 'query'), async (req, res) => {
    const products = await listProducts(store)
    const data = products.map((product) => ({
      productId: product.id,
      name: product.name,
      sku: product.sku,
      category: product.category,
      warehouse: product.warehouse,
      quantity: product.quantity,
      unitPrice: product.price,
      value: Math.round(product.quantity * product.price * 100) / 100,
    }))
    res.json({ data, meta: { totalValue: Math.round(data.reduce((sum, item) => sum + item.value, 0) * 100) / 100 } })
  })

  router.get('/stock-movement', validateRequest(dateRangeSchema, 'query'), async (req, res) => {
    const data = (await listStockMovements(store)).filter((item) => isWithinRange(item.date, req.validated.query))
    res.json({ data, meta: { total: data.length } })
  })

  router.get('/product-performance', validateRequest(dateRangeSchema, 'query'), async (req, res) => {
    const sales = completedSalesOrders((await listSalesOrders(store)).filter((order) => isWithinRange(order.date, req.validated.query)))
    res.json({ data: productPerformance(sales) })
  })

  router.get('/supplier-performance', validateRequest(dateRangeSchema, 'query'), async (req, res) => {
    const range = req.validated.query
    const orders = (await listPurchaseOrders(store)).filter((order) => isWithinRange(order.orderDate, range))
    const suppliers = await listSuppliers(store)
    const data = suppliers.map((supplier) => {
      const supplierOrders = orders.filter((order) => order.supplier.toLowerCase() === supplier.name.toLowerCase())
      const received = supplierOrders.filter((order) => order.status === 'Received').length
      return {
        supplierId: supplier.id,
        name: supplier.name,
        orderCount: supplierOrders.length,
        purchaseValue: Math.round(supplierOrders.reduce((sum, order) => sum + order.total, 0) * 100) / 100,
        receivedOrders: received,
        onTimeDeliveryRate: supplierOrders.length ? Math.round(received / supplierOrders.length * 100) : null,
      }
    })
    res.json({ data })
  })

  router.get('/sales-trends', validateRequest(dateRangeSchema, 'query'), async (req, res) => {
    const sales = completedSalesOrders((await listSalesOrders(store)).filter((order) => isWithinRange(order.date, req.validated.query)))
    res.json({
      data: {
        monthlyRevenue: groupByMonth(sales, 'date', 'total', 'revenue'),
        totalRevenue: Math.round(sales.reduce((sum, order) => sum + order.total, 0) * 100) / 100,
        orderCount: sales.length,
      },
    })
  })

  return router
}
