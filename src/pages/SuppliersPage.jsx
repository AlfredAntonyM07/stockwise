import { useMemo, useState } from 'react'
import { Building2, Eye, Mail, MapPin, Pencil, Phone, Plus, Search, Trash2, Truck } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import DataTable from '../components/DataTable'
import StatusBadge from '../components/StatusBadge'
import RecordModal from '../components/RecordModal'
import Modal from '../components/Modal'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { useAuth } from '../hooks/AuthContext'

const supplierFields = [
  { key: 'name', label: 'Company name', wide: true },
  { key: 'contact', label: 'Contact person' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'phone', label: 'Phone' },
  { key: 'location', label: 'Location' },
  { key: 'status', label: 'Supplier status', options: ['Active', 'On hold'] },
]

export default function SuppliersPage() {
  const { suppliers, saveSupplier, deleteSupplier, search } = useWorkspaceData()
  const { user } = useAuth()
  const canEdit = ['Admin', 'Manager'].includes(user.role)
  const canDelete = user.role === 'Admin'
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState(null)
  const [selected, setSelected] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [actionError, setActionError] = useState('')
  const filtered = useMemo(() => {
    const text = `${search} ${query}`.trim().toLowerCase()
    return suppliers.filter((supplier) => !text || `${supplier.name} ${supplier.contact} ${supplier.email} ${supplier.location}`.toLowerCase().includes(text))
  }, [suppliers, search, query])

  async function handleSaveSupplier(values) {
    await saveSupplier(values)
    setDialog(null)
  }

  const columns = [
    { key: 'name', label: 'SUPPLIER', render: (row) => <div className="supplier-cell"><span className="supplier-icon"><Building2 size={17} /></span><span><strong>{row.name}</strong><small>{row.contact}</small></span></div> },
    { key: 'email', label: 'CONTACT', render: (row) => <div className="contact-cell"><span><Mail size={13} />{row.email}</span><span><Phone size={13} />{row.phone}</span></div> },
    { key: 'location', label: 'LOCATION', render: (row) => <span className="location-cell"><MapPin size={14} />{row.location}</span> },
    { key: 'products', label: 'PRODUCTS', render: (row) => `${row.products} products` },
    { key: 'status', label: 'STATUS', render: (row) => <StatusBadge>{row.status}</StatusBadge> },
    { key: 'actions', label: '', sortable: false, className: 'actions-cell', render: (row) => <div className="row-actions"><button aria-label="View supplier" title="View supplier" onClick={() => { setSelected(row); setDialog('view') }}><Eye size={16} /></button>{canEdit && <button aria-label="Edit supplier" title="Edit supplier" onClick={() => { setSelected(row); setDialog('edit') }}><Pencil size={15} /></button>}{canDelete && <button className="danger-action" aria-label="Delete supplier" title="Delete supplier" onClick={() => { setActionError(''); setDeleteTarget(row) }}><Trash2 size={15} /></button>}</div> },
  ]

  return <>
    <PageHeader eyebrow="OPERATIONS / PARTNERS" title="Suppliers" description="Build stronger supplier relationships and keep sourcing on track."
      actions={canEdit && <button className="button button-primary" onClick={() => { setSelected(null); setDialog('create') }}><Plus size={17} /> Add supplier</button>} />
    <div className="supplier-kpis"><div className="supplier-kpi"><span className="summary-icon summary-blue"><Truck size={18} /></span><div><small>Total suppliers</small><strong>{suppliers.length}</strong></div></div><div className="supplier-kpi"><span className="summary-icon summary-green"><Building2 size={18} /></span><div><small>Active partners</small><strong>{suppliers.filter((item) => item.status === 'Active').length}</strong></div></div><div className="supplier-kpi"><span className="summary-icon summary-violet">#</span><div><small>Products sourced</small><strong>{suppliers.reduce((sum, item) => sum + Number(item.products), 0)}</strong></div></div></div>
    <Panel title="Supplier directory" subtitle={`${filtered.length} suppliers in your network`}>
      <div className="table-toolbar"><label className="table-search"><Search size={16} /><input placeholder="Search suppliers..." value={query} onChange={(event) => setQuery(event.target.value)} /></label><span className="subtle-caption">Live supplier directory · {user.role}</span></div>
      <DataTable columns={columns} rows={filtered} emptyMessage="No suppliers match your search" />
      <div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{suppliers.length}</strong> suppliers</span><span>Workspace supplier data</span></div>
    </Panel>
    <RecordModal open={Boolean(dialog)} onClose={() => setDialog(null)} title={dialog === 'view' ? 'Supplier details' : dialog === 'edit' ? 'Edit supplier' : 'Add supplier'} subtitle={dialog === 'view' ? selected?.name : 'Keep supplier contact details up to date.'} fields={supplierFields} values={selected || { products: 0, status: 'Active' }} readOnly={dialog === 'view'} onSubmit={handleSaveSupplier} />
    <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Remove supplier?" subtitle="Suppliers referenced by purchase orders cannot be removed."><div className="confirm-content">Remove <strong>{deleteTarget?.name}</strong> from the supplier directory?</div>{actionError && <div className="form-message" role="alert">{actionError}</div>}<div className="modal-actions"><button className="button button-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button><button className="button button-danger" onClick={async () => { try { await deleteSupplier(deleteTarget.id); setDeleteTarget(null) } catch (error) { setActionError(error.message) } }}><Trash2 size={15} /> Remove supplier</button></div></Modal>
  </>
}
