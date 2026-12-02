import { useMemo, useState } from 'react'
import { Download, Search, ShoppingCart } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import DataTable from '../components/DataTable'
import StatusBadge from '../components/StatusBadge'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { currency, exportCsv } from '../utils/exportCsv'

const transitions = {
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
}

export default function SalesPage() {
  const { sales, updateSalesOrderStatus, search } = useWorkspaceData()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('All statuses')
  const [actionError, setActionError] = useState('')
  const [savingOrderId, setSavingOrderId] = useState(null)
  const filtered = useMemo(() => sales.filter((order) => {
    const text = `${search} ${query}`.trim().toLowerCase()
    return (!text || `${order.order} ${order.customer} ${order.products}`.toLowerCase().includes(text)) && (status === 'All statuses' || order.status === status)
  }), [sales, search, query, status])
  const revenue = sales.filter((order) => order.status !== 'Cancelled').reduce((sum, order) => sum + order.total, 0)
  const columns = [
    { key: 'order', label: 'ORDER ID', render: (row) => <span className="strong-cell">{row.order}</span> },
    { key: 'customer', label: 'CUSTOMER' },
    { key: 'products', label: 'PRODUCTS' },
    { key: 'quantity', label: 'QTY', render: (row) => `${row.quantity} units` },
    { key: 'date', label: 'ORDER DATE' },
    { key: 'total', label: 'TOTAL AMOUNT', render: (row) => <span className="strong-cell">{currency(row.total)}</span> },
    { key: 'status', label: 'STATUS', render: (row) => transitions[row.status]?.length ? <select aria-label={`Update ${row.order} status`} value={row.status} disabled={savingOrderId === row.id} onChange={async (event) => { setActionError(''); setSavingOrderId(row.id); try { await updateSalesOrderStatus(row.id, event.target.value) } catch (error) { setActionError(error.message) } finally { setSavingOrderId(null) } }}><option value={row.status}>{row.status}</option>{transitions[row.status].map((next) => <option key={next}>{next}</option>)}</select> : <StatusBadge>{row.status}</StatusBadge> },
  ]
  return <>
    <PageHeader eyebrow="OPERATIONS / COMMERCE" title="Sales & orders" description="Follow customer orders from processing through delivery."
      actions={<button className="button button-secondary" onClick={() => exportCsv('stockwise-sales-orders.csv', filtered, [{ key: 'order', label: 'Order ID' }, { key: 'customer', label: 'Customer' }, { key: 'products', label: 'Products' }, { key: 'quantity', label: 'Quantity' }, { key: 'date', label: 'Order date' }, { key: 'total', label: 'Total' }, { key: 'status', label: 'Status' }])}><Download size={16} /> Export CSV</button>} />
    <div className="sales-summary-cards"><div><span className="summary-icon summary-blue"><ShoppingCart size={17} /></span><div><small>Orders this period</small><strong>{sales.length}</strong></div></div><div><span className="summary-icon summary-green">$</span><div><small>Sales value</small><strong>{currency(revenue)}</strong></div></div><div><span className="summary-icon summary-amber"><ShoppingCart size={17} /></span><div><small>Processing</small><strong>{sales.filter((order) => order.status === 'Processing').length}</strong></div></div><div><span className="summary-icon summary-violet">✓</span><div><small>Delivered</small><strong>{sales.filter((order) => order.status === 'Delivered').length}</strong></div></div></div>
    {actionError && <div className="form-message" role="alert">{actionError}</div>}
    <Panel title="Customer orders" subtitle={`${filtered.length} customer orders in the selected workspace`}>
      <div className="table-toolbar"><label className="table-search"><Search size={16} /><input placeholder="Search order or customer..." value={query} onChange={(event) => setQuery(event.target.value)} /></label><select aria-label="Filter orders by status" value={status} onChange={(event) => setStatus(event.target.value)}><option>All statuses</option>{['Processing', 'Shipped', 'Delivered', 'Cancelled'].map((value) => <option key={value}>{value}</option>)}</select></div>
      <DataTable columns={columns} rows={filtered} emptyMessage="No customer orders match your filters" />
      <div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{sales.length}</strong> orders</span><span>Live sales data</span></div>
    </Panel>
  </>
}
