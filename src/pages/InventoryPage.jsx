import { useMemo, useState } from 'react'
import { Eye, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import DataTable from '../components/DataTable'
import StatusBadge from '../components/StatusBadge'
import RecordModal from '../components/RecordModal'
import Modal from '../components/Modal'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { useAuth } from '../hooks/AuthContext'
import { currency, exportCsv } from '../utils/exportCsv'

const productFields = [
  { key: 'name', label: 'Product name', wide: true },
  { key: 'sku', label: 'SKU' },
  { key: 'category', label: 'Category' },
  { key: 'warehouse', label: 'Warehouse' },
  { key: 'quantity', label: 'Available quantity', type: 'number', min: 0 },
  { key: 'reorderLevel', label: 'Reorder level', type: 'number', min: 0 },
  { key: 'price', label: 'Unit price ($)', type: 'number', min: 0, step: '0.01' },
]

function ProductActions({ onView, onEdit, onDelete, canEdit, canDelete }) {
  return <div className="row-actions"><button title="View product" aria-label="View product" onClick={onView}><Eye size={16} /></button>{canEdit && <button title="Edit product" aria-label="Edit product" onClick={onEdit}><Pencil size={15} /></button>}{canDelete && <button className="danger-action" title="Delete product" aria-label="Delete product" onClick={onDelete}><Trash2 size={15} /></button>}</div>
}

export default function InventoryPage() {
  const { products, warehouses, saveProduct, deleteProduct, search } = useWorkspaceData()
  const { user } = useAuth()
  const canEdit = ['Admin', 'Manager'].includes(user.role)
  const canDelete = user.role === 'Admin'
  const [category, setCategory] = useState('All categories')
  const [status, setStatus] = useState('All statuses')
  const [dialog, setDialog] = useState(null)
  const [selected, setSelected] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [tableSearch, setTableSearch] = useState('')
  const [actionError, setActionError] = useState('')
  const categories = [...new Set(products.map((item) => item.category))].sort()
  const fields = productFields.map((field) => field.key === 'warehouse'
    ? { ...field, options: warehouses.map((item) => item.name) }
    : field.key === 'category' ? { ...field, options: categories }
    : field)
  const filtered = useMemo(() => products.filter((item) => {
    const query = `${search} ${tableSearch}`.trim().toLowerCase()
    return (!query || `${item.name} ${item.sku} ${item.category} ${item.warehouse}`.toLowerCase().includes(query))
      && (category === 'All categories' || item.category === category)
      && (status === 'All statuses' || item.status === status)
  }), [products, search, tableSearch, category, status])

  async function handleSaveProduct(values) {
    await saveProduct({ ...values, quantity: Number(values.quantity), reorderLevel: Number(values.reorderLevel), price: Number(values.price) })
    setDialog(null)
  }

  const columns = [
    { key: 'name', label: 'PRODUCT', render: (row) => <div className="product-cell"><span className="product-thumb"><Package size={17} /></span><span><strong>{row.name}</strong><small>{row.sku}</small></span></div> },
    { key: 'category', label: 'CATEGORY' },
    { key: 'warehouse', label: 'WAREHOUSE' },
    { key: 'quantity', label: 'AVAILABLE', render: (row) => <span className="quantity-cell">{row.quantity}<small> units</small></span> },
    { key: 'reorderLevel', label: 'REORDER AT', render: (row) => `${row.reorderLevel} units` },
    { key: 'price', label: 'UNIT PRICE', render: (row) => currency(row.price) },
    { key: 'status', label: 'STATUS', render: (row) => <StatusBadge>{row.status}</StatusBadge> },
    { key: 'actions', label: '', sortable: false, className: 'actions-cell', render: (row) => <ProductActions canEdit={canEdit} canDelete={canDelete} onView={() => { setSelected(row); setDialog('view') }} onEdit={() => { setSelected(row); setDialog('edit') }} onDelete={() => { setActionError(''); setDeleteTarget(row) }} /> },
  ]

  return <>
    <PageHeader eyebrow="OPERATIONS / INVENTORY" title="Inventory" description="Manage products, stock levels, and warehouse allocation."
      actions={<><button className="button button-secondary" onClick={() => exportCsv('stockwise-inventory.csv', filtered, [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'warehouse', label: 'Warehouse' }, { key: 'quantity', label: 'Quantity' }, { key: 'reorderLevel', label: 'Reorder level' }, { key: 'price', label: 'Unit price' }, { key: 'status', label: 'Status' }])}>Export CSV</button>{canEdit && <button className="button button-primary" onClick={() => { setSelected(null); setDialog('create') }}><Plus size={17} /> Add product</button>}</>} />
    <div className="inventory-summary"><div><span className="summary-icon summary-blue"><Package size={18} /></span><span><small>Total SKUs</small><strong>{products.length}</strong></span></div><div><span className="summary-icon summary-amber">!</span><span><small>Low stock</small><strong>{products.filter((item) => item.status === 'Low stock').length}</strong></span></div><div><span className="summary-icon summary-red">×</span><span><small>Out of stock</small><strong>{products.filter((item) => item.status === 'Out of stock').length}</strong></span></div><div><span className="summary-icon summary-green">$</span><span><small>Total value</small><strong>{currency(products.reduce((sum, item) => sum + item.quantity * item.price, 0))}</strong></span></div></div>
    <Panel title="All products" subtitle={`${filtered.length} products in your inventory`}>
      <div className="table-toolbar">
        <label className="table-search"><Search size={16} /><input placeholder="Search products..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label>
        <div className="filter-group"><select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}><option>All categories</option>{categories.map((value) => <option key={value}>{value}</option>)}</select><select aria-label="Filter by stock status" value={status} onChange={(event) => setStatus(event.target.value)}><option>All statuses</option>{['In stock', 'Low stock', 'Out of stock'].map((value) => <option key={value}>{value}</option>)}</select></div>
      </div>
      <DataTable columns={columns} rows={filtered} emptyMessage="No products match these filters" />
      <div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{products.length}</strong> products</span><span>Live inventory · {user.role}</span></div>
    </Panel>
    <RecordModal open={Boolean(dialog) && dialog !== 'delete'} onClose={() => setDialog(null)} title={dialog === 'view' ? 'Product details' : dialog === 'edit' ? 'Edit product' : 'Add product'} subtitle={dialog === 'view' ? selected?.name : 'Stock status is calculated from available quantity and reorder level.'} fields={fields} values={selected || { quantity: 0, reorderLevel: 10, price: 0 }} readOnly={dialog === 'view'} onSubmit={handleSaveProduct} />
    <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete product?" subtitle="The API will prevent deletion when the product is used by sales orders."><div className="confirm-content">Are you sure you want to remove <strong>{deleteTarget?.name}</strong> from inventory?</div>{actionError && <div className="form-message" role="alert">{actionError}</div>}<div className="modal-actions"><button className="button button-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button><button className="button button-danger" onClick={async () => { try { await deleteProduct(deleteTarget.id); setDeleteTarget(null) } catch (error) { setActionError(error.message) } }}><Trash2 size={15} /> Delete product</button></div></Modal>
  </>
}
