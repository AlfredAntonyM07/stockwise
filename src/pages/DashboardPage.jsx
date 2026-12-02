import {
  Activity, AlertTriangle, ArrowRight, Boxes, ClipboardList, Package, Plus, ShoppingCart, Truck,
} from 'lucide-react'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader'
import StatCard from '../components/StatCard'
import Panel from '../components/Panel'
import StatusBadge from '../components/StatusBadge'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { useAuth } from '../hooks/AuthContext'
import { currency } from '../utils/exportCsv'

const chartTooltip = { contentStyle: { border: '1px solid #e8ebf1', borderRadius: 10, boxShadow: '0 8px 24px #17203312' }, labelStyle: { color: '#28344a', fontWeight: 600 }, itemStyle: { fontSize: 12 } }
const categoryColors = ['#3569e8', '#20a88a', '#f0a43a', '#9570dc', '#e36a62']

export default function DashboardPage() {
  const { products, suppliers, purchaseOrders, warehouses, notifications, dashboard } = useWorkspaceData()
  const { user } = useAuth()
  const canManageProducts = ['Admin', 'Manager'].includes(user.role)
  const kpis = dashboard?.kpis || {}
  const lowStockCount = products.filter((item) => item.quantity > 0 && item.quantity <= item.reorderLevel).length
  const outStockCount = products.filter((item) => item.quantity === 0).length
  const inventoryValue = kpis.inventoryValue || 0
  const inventoryByCategory = (dashboard?.inventoryByCategory || []).map((item, index) => ({
    name: item.category,
    value: item.percentage,
    color: categoryColors[index % categoryColors.length],
  }))
  const stockMovement = dashboard?.monthlyStockMovement || []
  const salesByMonth = dashboard?.monthlySales || []
  const topProducts = dashboard?.topProducts || []
  const recentMovements = dashboard?.recentStockMovements || []
  const alerts = products.filter((item) => item.quantity <= item.reorderLevel).slice(0, 3).map((item) => ({
    id: item.id,
    title: item.name,
    text: item.quantity === 0 ? `Out of stock at ${item.warehouse}` : `${item.quantity} units remaining · reorder level is ${item.reorderLevel}`,
    kind: item.quantity === 0 ? 'Out of stock' : 'Low stock',
  }))
  const activities = recentMovements.map((item) => ({
    title: item.direction === 'inbound' ? 'Stock received' : 'Stock issued',
    detail: `${item.productName} · ${item.quantity} units · ${item.warehouse}`,
    time: new Date(item.date).toLocaleString(),
    icon: item.direction === 'inbound' ? 'box' : 'cart',
  }))
  const salesTotal = salesByMonth.reduce((sum, row) => sum + row.revenue, 0)
  const latestSalesMonth = salesByMonth[salesByMonth.length - 1]
  const activeSuppliers = suppliers.filter((supplier) => supplier.status === 'Active').length

  return (
    <>
      <PageHeader eyebrow={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase()} title={`Welcome, ${user.fullName.split(' ')[0]}`} description="Here’s what’s happening across your operations today."
        actions={<><Link className="button button-secondary" to="/reports"><Activity size={16} /> View reports</Link>{canManageProducts && <Link className="button button-primary" to="/inventory"><Plus size={17} /> Add product</Link>}</>} />
      <div className="dashboard-kpis">
        <StatCard label="Total products" value={(kpis.totalProducts ?? products.length).toLocaleString()} change="Live" icon={Package} tone="blue" />
        <StatCard label="Inventory value" value={currency(inventoryValue)} change="Current" icon={Boxes} tone="green" />
        <StatCard label="Low stock items" value={lowStockCount.toString().padStart(2, '0')} change="Needs attention" trend="down" icon={AlertTriangle} tone="amber" note="reorder recommended" />
        <StatCard label="Out of stock" value={outStockCount.toString().padStart(2, '0')} change={`${outStockCount} urgent`} trend="down" icon={Package} tone="red" note="across all warehouses" />
      </div>
      <div className="dashboard-charts">
        <Panel title="Stock movement" subtitle="Units received and shipped over time" className="stock-chart-panel">
          <div className="chart-legend"><span><i className="legend-blue" />Received</span><span><i className="legend-green" />Shipped</span><span className="chart-period">Last 6 months <span>⌄</span></span></div>
          <div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={stockMovement} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
            <defs><linearGradient id="receivedFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3569e8" stopOpacity={0.14} /><stop offset="100%" stopColor="#3569e8" stopOpacity={0} /></linearGradient><linearGradient id="shippedFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#20a88a" stopOpacity={0.12} /><stop offset="100%" stopColor="#20a88a" stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid stroke="#eef0f4" vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 11 }} dy={8} /><YAxis tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 11 }} /><Tooltip {...chartTooltip} />
            <Area type="monotone" dataKey="inbound" name="Received" stroke="#3569e8" strokeWidth={2.5} fill="url(#receivedFill)" /><Area type="monotone" dataKey="outbound" name="Shipped" stroke="#20a88a" strokeWidth={2.5} fill="url(#shippedFill)" />
          </AreaChart></ResponsiveContainer></div>
        </Panel>
        <Panel title="Inventory by category" subtitle="Current product mix">
          <div className="category-chart">
            <div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={inventoryByCategory} dataKey="value" nameKey="name" innerRadius={55} outerRadius={76} paddingAngle={4} stroke="none">{inventoryByCategory.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip {...chartTooltip} formatter={(value) => [`${value}%`, 'Share']} /></PieChart></ResponsiveContainer>            <div className="donut-label"><strong>{products.length}</strong><span>SKUs</span></div></div>
            <div className="category-legend">{inventoryByCategory.map((item) => <div key={item.name}><span><i style={{ backgroundColor: item.color }} />{item.name}</span><strong>{item.value}%</strong></div>)}</div>
          </div>
        </Panel>
      </div>
      <div className="dashboard-lower">
        <Panel title="Sales overview" subtitle="Revenue performance" action={<span className="panel-trend">{currency(salesTotal)} <small>in selected data</small></span>}>
          <div className="sales-total"><strong>{currency(latestSalesMonth?.revenue || 0)}</strong><span>{latestSalesMonth?.month || 'Latest period'} revenue</span></div>
          <div className="sales-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={salesByMonth} margin={{ top: 6, right: 4, left: -25, bottom: 0 }}><CartesianGrid stroke="#eef0f4" vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 10 }} /><YAxis tickLine={false} axisLine={false} tick={{ fill: '#929bac', fontSize: 10 }} tickFormatter={(value) => `$${value / 1000}k`} /><Tooltip {...chartTooltip} formatter={(value) => [currency(value), 'Revenue']} /><Bar dataKey="revenue" fill="#3569e8" radius={[4, 4, 0, 0]} maxBarSize={28} /></BarChart></ResponsiveContainer></div>
        </Panel>
        <Panel title="Top-selling products" subtitle="By units sold in recorded orders" action={<Link className="panel-link" to="/reports">Full report <ArrowRight size={14} /></Link>}>
          <div className="top-products-list">{topProducts.map((item, index) => <div className="top-product" key={item.sku}><span className="rank-number">{String(index + 1).padStart(2, '0')}</span><div className="top-product-name"><strong>{item.name}</strong><small>{item.sku}</small></div><strong className="units-sold">{item.unitsSold}<small> units</small></strong></div>)}</div>
        </Panel>
      </div>
      <div className="dashboard-bottom">
        <Panel title="Recent activity" subtitle="Latest updates from your team" action={<Link className="plain-link" to="/notifications">View activity</Link>}>
          <div className="activity-list">{activities.map((item, index) => <div className="activity-row" key={`${item.title}-${item.detail}`}><div className={`activity-icon activity-${item.icon}`}>{item.icon === 'check' ? <ClipboardList size={15} /> : item.icon === 'box' ? <Package size={15} /> : item.icon === 'cart' ? <ShoppingCart size={15} /> : <AlertTriangle size={15} />}</div><div className="activity-copy"><strong>{item.title}</strong><span>{item.detail}</span></div><time>{item.time}</time>{index < activities.length - 1 && <i className="activity-line" />}</div>)}</div>
        </Panel>
        <Panel title="Stock alerts" subtitle="Items that need your attention" action={<Link className="panel-link" to="/notifications">View all <ArrowRight size={14} /></Link>}>
          <div className="alert-list">{alerts.map((item) => <div className="alert-row" key={item.id}><div className={`alert-indicator ${item.kind === 'Out of stock' ? 'alert-red' : 'alert-amber'}`} /><div className="alert-copy"><strong>{item.title}</strong><span>{item.text}</span></div><StatusBadge>{item.kind === 'Out of stock' ? 'Critical' : 'Low stock'}</StatusBadge></div>)}</div>
        </Panel>
      </div>
      <Panel title="Recent purchase orders" subtitle="Track your latest supplier orders" action={<Link className="panel-link" to="/purchase-orders">All purchase orders <ArrowRight size={14} /></Link>}>
        <div className="table-scroll"><table className="data-table compact-table"><thead><tr><th>ORDER</th><th>SUPPLIER</th><th>ORDER DATE</th><th>EXPECTED</th><th>AMOUNT</th><th>STATUS</th></tr></thead><tbody>{purchaseOrders.slice(0, 4).map((order) => <tr key={order.number}><td className="strong-cell">{order.number}</td><td>{order.supplier}</td><td>{order.orderDate}</td><td>{order.expected}</td><td className="strong-cell">{currency(order.total)}</td><td><StatusBadge>{order.status}</StatusBadge></td></tr>)}</tbody></table></div>
      </Panel>
      <div className="dashboard-footnote"><Truck size={14} /> Tracking {activeSuppliers} active suppliers across {new Set(warehouses.map((item) => item.id)).size} warehouses · {notifications.filter((item) => !item.read).length} unread notifications.</div>
    </>
  )
}
