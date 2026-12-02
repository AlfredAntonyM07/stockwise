import { useMemo, useState } from 'react'
import { ClipboardList, Eye, Plus, Search, ShoppingCart } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import DataTable from '../components/DataTable'
import StatusBadge from '../components/StatusBadge'
import RecordModal from '../components/RecordModal'
import Modal from '../components/Modal'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { useAuth } from '../hooks/AuthContext'
import { currency, exportCsv } from '../utils/exportCsv'

const statuses = ['Draft', 'Pending', 'Approved', 'Ordered', 'Received', 'Cancelled']

export default function PurchaseOrdersPage() {
  const { purchaseOrders, createPurchaseOrder, updatePurchaseOrderStatus, suppliers, products, warehouses, search } = useWorkspaceData()
  const { user } = useAuth()
  const canManage = ['Admin', 'Manager'].includes(user.role)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All statuses')
  const [dialog, setDialog] = useState(null)
  const [selected, setSelected] = useState(null)
  const [statusDraft, setStatusDraft] = useState('')
  const [actionError, setActionError] = useState('')
  const transitions = {
    Draft: ['Pending', 'Cancelled'],
    Pending: ['Approved', 'Cancelled'],
    Approved: ['Ordered', 'Cancelled'],
    Ordered: ['Received', 'Cancelled'],
    Received: [],
    Cancelled: [],
  }
  const allowedStatuses = selected ? transitions[selected.status] || [] : []
  const newFields = [
    { key: 'supplier', label: 'Supplier', wide: true, options: suppliers.filter((item) => item.status === 'Active').map((item) => item.name) },
    { key: 'orderDate', label: 'Order date', type: 'date' },
    { key: 'expected', label: 'Expected delivery', type: 'date' },
    { key: 'productId', label: 'Product', options: products.map((item) => ({ value: item.id, label: `${item.name} · ${item.sku}` })) },
    { key: 'warehouseId', label: 'Receiving warehouse', options: warehouses.map((item) => ({ value: item.id, label: item.name })) },
    { key: 'quantity', label: 'Quantity ordered', type: 'number', min: 1 },
    { key: 'unitCost', label: 'Unit cost ($)', type: 'number', min: 0, step: '0.01' },
    { key: 'status', label: 'Initial status', options: ['Draft'] },
  ]
  const detailFields = [
    { key: 'number', label: 'Purchase order' }, { key: 'supplier', label: 'Supplier' },
    { key: 'orderDate', label: 'Order date' }, { key: 'expected', label: 'Expected delivery' },
    { key: 'items', label: 'Line items' }, { key: 'total', label: 'Total cost', render: (value) => currency(value) },
    { key: 'status', label: 'Order status' },
  ]
  const filtered = useMemo(() => purchaseOrders.filter((order) => {
    const text = `${search} ${query}`.trim().toLowerCase()
    return (!text || `${order.number} ${order.supplier}`.toLowerCase().includes(text)) && (filter === 'All statuses' || order.status === filter)
  }), [purchaseOrders, search, query, filter])

  async function handleCreateOrder(values) {
    const lineItems = [{
      productId: Number(values.productId),
      warehouseId: Number(values.warehouseId),
      quantity: Number(values.quantity),
      unitCost: Number(values.unitCost),
    }]
    await createPurchaseOrder({
      supplier: values.supplier,
      orderDate: values.orderDate,
      expected: values.expected,
      status: values.status,
      items: lineItems.length,
      total: lineItems.reduce((sum, item) => sum + item.quantity * item.unitCost, 0),
      lineItems,
    })
    setDialog(null)
  }

  async function handleOrderStatus(event) {
    event.preventDefault()
    setActionError('')
    try {
      const updated = await updatePurchaseOrderStatus(selected.id, statusDraft)
      setSelected(updated)
      setDialog(null)
    } catch (error) {
      setActionError(error.message)
    }
  }

  const columns = [
    { key: 'number', label: 'ORDER NUMBER', render: (row) => <span className="strong-cell">{row.number}</span> },
    { key: 'supplier', label: 'SUPPLIER' },
    { key: 'orderDate', label: 'ORDER DATE' },
    { key: 'expected', label: 'EXPECTED DELIVERY' },
    { key: 'items', label: 'ITEMS', render: (row) => `${row.items} items` },
    { key: 'total', label: 'TOTAL COST', render: (row) => <span className="strong-cell">{currency(row.total)}</span> },
    { key: 'status', label: 'STATUS', render: (row) => <StatusBadge>{row.status}</StatusBadge> },
    { key: 'actions', label: '', sortable: false, className: 'actions-cell', render: (row) => <button className="row-icon-button" aria-label={`View ${row.number}`} onClick={() => { setSelected(row); setStatusDraft(transitions[row.status]?.[0] || row.status); setActionError(''); setDialog('view') }}><Eye size={16} /></button> },
  ]

  return <>
    <PageHeader eyebrow="OPERATIONS / PROCUREMENT" title="Purchase orders" description="Create, track, and manage purchasing from your suppliers."
      actions={<><button className="button button-secondary" onClick={() => exportCsv('stockwise-purchase-orders.csv', filtered, [{ key: 'number', label: 'Order number' }, { key: 'supplier', label: 'Supplier' }, { key: 'orderDate', label: 'Order date' }, { key: 'expected', label: 'Expected delivery' }, { key: 'items', label: 'Items' }, { key: 'total', label: 'Total' }, { key: 'status', label: 'Status' }])}>Export CSV</button>{canManage && <button className="button button-primary" onClick={() => { setActionError(''); setDialog('create') }} disabled={!suppliers.some((supplier) => supplier.status === 'Active') || !products.length || !warehouses.length}><Plus size={17} /> Create order</button>}</>} />
    <div className="order-status-cards">{statuses.slice(1, 5).map((value) => <div key={value} className="order-status-card"><span className={`order-status-dot dot-${value.toLowerCase()}`} /><small>{value}</small><strong>{purchaseOrders.filter((order) => order.status === value).length}</strong></div>)}</div>
    <Panel title="Purchase order register" subtitle={`${filtered.length} orders · Track supplier commitments`}>
      <div className="table-toolbar"><label className="table-search"><Search size={16} /><input placeholder="Search order or supplier..." value={query} onChange={(event) => setQuery(event.target.value)} /></label><select aria-label="Filter purchase orders by status" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All statuses</option>{statuses.map((value) => <option key={value}>{value}</option>)}</select></div>
      <DataTable columns={columns} rows={filtered} emptyMessage="No purchase orders match these filters" />
      <div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{purchaseOrders.length}</strong> orders</span><span>Live purchase data · {user.role}</span></div>
    </Panel>
    <div className="info-strip"><ShoppingCart size={17} /><span>Purchase order changes are validated and saved by the StockWise API.</span></div>
    <RecordModal open={dialog === 'create'} onClose={() => setDialog(null)} title="Create purchase order" subtitle="Select the product, receiving warehouse, and ordered quantity." fields={newFields} values={{ supplier: suppliers.find((item) => item.status === 'Active')?.name || '', orderDate: new Date().toISOString().slice(0, 10), expected: '', productId: products[0]?.id || '', warehouseId: warehouses.find((item) => item.name === products[0]?.warehouse)?.id || warehouses[0]?.id || '', quantity: 1, unitCost: products[0]?.price || 0, status: 'Draft' }} validate={(values) => values.expected < values.orderDate ? 'Expected delivery must be on or after the order date.' : ''} onSubmit={handleCreateOrder} />
    <Modal open={dialog === 'view'} onClose={() => setDialog(null)} title="Purchase order details" subtitle={selected?.number}>
      <div className="purchase-detail-content">
        <div className="purchase-detail-grid">
          {detailFields.filter((field) => field.key !== 'status').map((field) => <div key={field.key}><small>{field.label}</small><strong>{field.render ? field.render(selected?.[field.key]) : selected?.[field.key]}</strong></div>)}
          <div><small>Current status</small><StatusBadge>{selected?.status}</StatusBadge></div>
        </div>
        {selected?.lineItems?.length > 0 && <div className="table-scroll"><table className="data-table compact-table"><thead><tr><th>PRODUCT</th><th>WAREHOUSE</th><th>QTY</th><th>UNIT COST</th></tr></thead><tbody>{selected.lineItems.map((item, index) => <tr key={`${item.productId}-${index}`}><td>{item.name || item.productName || item.sku}</td><td>{item.warehouse || item.warehouseName}</td><td>{item.quantity}</td><td>{currency(item.unitCost)}</td></tr>)}</tbody></table></div>}
        <form className="purchase-status-form" onSubmit={handleOrderStatus}>
          <label htmlFor="purchase-status">Update order status</label>
          {canManage && allowedStatuses.length > 0 ? <select id="purchase-status" value={statusDraft} onChange={(event) => setStatusDraft(event.target.value)}>{allowedStatuses.map((value) => <option key={value}>{value}</option>)}</select> : <StatusBadge>{selected?.status}</StatusBadge>}
          {actionError && <div className="form-message" role="alert">{actionError}</div>}
          <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setDialog(null)}>Close</button>{canManage && allowedStatuses.length > 0 && <button type="submit" className="button button-primary">Update status</button>}</div>
        </form>
      </div>
    </Modal>
  </>
}
