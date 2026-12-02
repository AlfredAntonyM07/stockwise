import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Download, FileBarChart, TrendingUp } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import DataTable from '../components/DataTable'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { currency, exportCsv } from '../utils/exportCsv'

const tooltipStyle = { contentStyle: { border: '1px solid #e8ebf1', borderRadius: 10, boxShadow: '0 8px 24px #17203312' }, labelStyle: { color: '#28344a', fontWeight: 600 }, itemStyle: { fontSize: 12 } }
const chartColors = ['#3569e8', '#20a88a', '#f0a43a', '#9570dc', '#e36a62']

function getDateRange(period) {
  const end = new Date()
  const start = new Date(end)
  if (period === 'Last 30 days') start.setDate(start.getDate() - 29)
  else if (period === 'Last 90 days') start.setDate(start.getDate() - 89)
  else if (period === 'Last 6 months') start.setMonth(start.getMonth() - 5, 1)
  else start.setMonth(0, 1)
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) }
}

function monthLabel(value) {
  const date = new Date(value)
  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

function groupMovements(movements) {
  const months = new Map()
  for (const movement of movements) {
    const key = String(movement.date).slice(0, 7)
    const current = months.get(key) || { month: monthLabel(`${key}-01T00:00:00`), inbound: 0, outbound: 0 }
    current[movement.direction] += movement.quantity
    months.set(key, current)
  }
  return [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, values]) => values)
}

export default function ReportsPage() {
  const { products, suppliers, purchaseOrders, loadReport } = useWorkspaceData()
  const [period, setPeriod] = useState('Last 6 months')
  const [stockMovements, setStockMovements] = useState([])
  const [productPerformance, setProductPerformance] = useState([])
  const [supplierPerformance, setSupplierPerformance] = useState([])
  const [salesTrends, setSalesTrends] = useState({ monthlyRevenue: [], totalRevenue: 0, orderCount: 0 })
  const [reportError, setReportError] = useState('')
  const range = useMemo(() => getDateRange(period), [period])

  useEffect(() => {
    let active = true
    setReportError('')
    Promise.all([
      loadReport('stock-movement', range),
      loadReport('product-performance', range),
      loadReport('supplier-performance', range),
      loadReport('sales-trends', range),
    ]).then(([movements, productsReport, suppliersReport, salesReport]) => {
      if (!active) return
      setStockMovements(movements)
      setProductPerformance(productsReport)
      setSupplierPerformance(suppliersReport)
      setSalesTrends(salesReport)
    }).catch((error) => {
      if (active) setReportError(error.message)
    })
    return () => { active = false }
  }, [loadReport, range])

  const monthlyStock = useMemo(() => groupMovements(stockMovements), [stockMovements])
  const monthlySales = salesTrends.monthlyRevenue || []
  const salesByProduct = new Map(productPerformance.map((item) => [item.sku, item.unitsSold]))
  const reportRows = useMemo(() => products.map((product) => ({
    product: product.name,
    sku: product.sku,
    category: product.category,
    stockValue: product.quantity * product.price,
    available: product.quantity,
    salesUnits: salesByProduct.get(product.sku) || 0,
  })), [products, productPerformance])
  const inventoryValue = products.reduce((sum, item) => sum + item.quantity * item.price, 0)
  const categories = [...products.reduce((counts, product) => counts.set(product.category, (counts.get(product.category) || 0) + 1), new Map())]
    .map(([name, count], index) => ({ name, value: products.length ? Math.round(count / products.length * 100) : 0, color: chartColors[index % chartColors.length] }))
  const supplierColumns = [
    { key: 'name', label: 'SUPPLIER' },
    { key: 'orderCount', label: 'ORDERS' },
    { key: 'purchaseValue', label: 'PURCHASE VALUE', render: (row) => currency(row.purchaseValue) },
    { key: 'onTimeDeliveryRate', label: 'RECEIVED ORDER RATE', render: (row) => row.onTimeDeliveryRate === null ? '—' : <span className="performance-cell"><span className="utilization-track"><span style={{ width: `${row.onTimeDeliveryRate}%` }} /></span>{row.onTimeDeliveryRate}%</span> },
  ]
  const supplierRows = suppliers.map((supplier) => supplierPerformance.find((item) => item.name === supplier.name) || {
    supplierId: supplier.id,
    name: supplier.name,
    orderCount: 0,
    purchaseValue: 0,
    onTimeDeliveryRate: null,
  })

  return <>
    <PageHeader eyebrow="INSIGHTS / REPORTING" title="Reports & analytics" description="A clearer view of inventory health and business performance."
      actions={<button className="button button-primary" onClick={() => exportCsv('stockwise-inventory-report.csv', reportRows, [{ key: 'product', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'stockValue', label: 'Inventory value' }, { key: 'available', label: 'Available units' }, { key: 'salesUnits', label: 'Units sold' }])}><Download size={16} /> Export report</button>} />
    <div className="report-toolbar"><div><span className="report-date-icon"><FileBarChart size={17} /></span><span><strong>Reporting period</strong><small>{range.from} to {range.to}</small></span></div><select aria-label="Select report date range" value={period} onChange={(event) => setPeriod(event.target.value)}>{['Last 30 days', 'Last 90 days', 'Last 6 months', 'This year'].map((value) => <option key={value}>{value}</option>)}</select></div>
    {reportError && <div className="form-message" role="alert">Unable to load reports: {reportError}</div>}
    <div className="report-kpis"><div><small>Inventory valuation</small><strong>{currency(inventoryValue)}</strong><span>Current on-hand inventory</span></div><div><small>Units moved</small><strong>{monthlyStock.reduce((sum, row) => sum + row.inbound + row.outbound, 0).toLocaleString()}</strong><span>Received and shipped</span></div><div><small>Sales revenue</small><strong>{currency(salesTrends.totalRevenue)}</strong><span>{salesTrends.orderCount} orders in period</span></div><div><small>Purchase spend</small><strong>{currency(purchaseOrders.reduce((sum, order) => sum + order.total, 0))}</strong><span>Across {purchaseOrders.length} purchase orders</span></div></div>
    <div className="report-chart-grid">
      <Panel title="Stock movement" subtitle={`Inventory throughput · ${period}`}><div className="report-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={monthlyStock} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="#eef0f4" vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 11 }} /><YAxis tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 11 }} /><Tooltip {...tooltipStyle} /><Line type="monotone" dataKey="inbound" name="Received" stroke="#3569e8" strokeWidth={2.5} dot={{ r: 3 }} /><Line type="monotone" dataKey="outbound" name="Shipped" stroke="#20a88a" strokeWidth={2.5} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div><div className="report-legend"><span><i className="legend-blue" />Received</span><span><i className="legend-green" />Shipped</span></div></Panel>
      <Panel title="Sales trends" subtitle={`Monthly revenue · ${period}`}><div className="report-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthlySales} margin={{ top: 10, right: 8, left: -22, bottom: 0 }}><CartesianGrid stroke="#eef0f4" vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 11 }} /><YAxis tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 10 }} tickFormatter={(value) => `$${value / 1000}k`} /><Tooltip {...tooltipStyle} formatter={(value) => [currency(value), 'Revenue']} /><Bar dataKey="revenue" fill="#3569e8" radius={[4, 4, 0, 0]} maxBarSize={30} /></BarChart></ResponsiveContainer></div></Panel>
      <Panel title="Inventory by category" subtitle="Share of tracked products"><div className="report-category-layout"><div className="report-pie"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={categories} dataKey="value" nameKey="name" innerRadius={45} outerRadius={68} paddingAngle={4} stroke="none">{categories.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip {...tooltipStyle} formatter={(value) => [`${value}%`, 'Share']} /></PieChart></ResponsiveContainer></div><div className="category-legend">{categories.map((item) => <div key={item.name}><span><i style={{ backgroundColor: item.color }} />{item.name}</span><strong>{item.value}%</strong></div>)}</div></div></Panel>
      <Panel title="Product performance" subtitle="Products sold in the selected period"><div className="performance-bars">{productPerformance.slice(0, 5).map((item, index) => <div className="performance-bar-row" key={item.sku}><div><span>{item.name}</span><strong>{item.unitsSold}</strong></div><div className="utilization-track"><span style={{ width: `${Math.max(14, item.unitsSold / (productPerformance[0]?.unitsSold || 1) * 100)}%`, background: chartColors[index % chartColors.length] }} /></div></div>)}</div>{productPerformance.length === 0 && <p className="subtle-caption">No product sales in this period.</p>}</Panel>
    </div>
    <Panel title="Supplier performance" subtitle={`Purchase activity · ${period}`}>
      <DataTable columns={supplierColumns} rows={supplierRows} />
      <div className="table-footer"><span>Metrics are calculated from purchase order records.</span><span>Use CSV export for inventory details</span></div>
    </Panel>
  </>
}
