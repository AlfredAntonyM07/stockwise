import { useMemo, useState } from 'react'
import { MapPin, Package, Search, Warehouse } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import DataTable from '../components/DataTable'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { currency } from '../utils/exportCsv'

export default function WarehousesPage() {
  const { warehouses, products, search } = useWorkspaceData()
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const text = `${search} ${query}`.trim().toLowerCase()
    return warehouses.filter((item) => !text || `${item.name} ${item.code} ${item.location} ${item.manager}`.toLowerCase().includes(text))
  }, [warehouses, search, query])
  const totalCapacity = warehouses.reduce((sum, item) => sum + item.capacity, 0)
  const totalUsed = warehouses.reduce((sum, item) => sum + item.used, 0)
  const totalAllocations = warehouses.reduce((sum, item) => sum + item.products, 0)
  const columns = [
    { key: 'name', label: 'WAREHOUSE', render: (row) => <div className="warehouse-cell"><span className="warehouse-icon"><Warehouse size={18} /></span><span><strong>{row.name}</strong><small>{row.code}</small></span></div> },
    { key: 'location', label: 'LOCATION', render: (row) => <span className="location-cell"><MapPin size={14} />{row.location}</span> },
    { key: 'capacity', label: 'CAPACITY', render: (row) => `${row.capacity.toLocaleString()} units` },
    { key: 'used', label: 'UTILIZATION', sortable: false, render: (row) => <div className="utilization-cell"><div className="utilization-track"><span style={{ width: `${Math.round(row.used / row.capacity * 100)}%` }} /></div><small>{Math.round(row.used / row.capacity * 100)}%</small></div> },
    { key: 'products', label: 'PRODUCTS', render: (row) => <span>{row.products} SKUs</span> },
    { key: 'manager', label: 'WAREHOUSE MANAGER' },
  ]
  return <>
    <PageHeader eyebrow="OPERATIONS / LOCATIONS" title="Warehouses" description="Monitor storage capacity, product allocation, and facility locations."
      actions={<span className="demo-pill">LIVE LOCATIONS</span>} />
    <div className="warehouse-summary-grid"><div className="warehouse-summary-card"><span className="summary-icon summary-blue"><Warehouse size={18} /></span><div><small>Active facilities</small><strong>{warehouses.length}</strong><span>Across your workspace</span></div></div><div className="warehouse-summary-card"><span className="summary-icon summary-green"><Package size={18} /></span><div><small>Combined capacity</small><strong>{totalCapacity.toLocaleString()} <small>units</small></strong><span>Tracked storage capacity</span></div></div><div className="warehouse-summary-card"><span className="summary-icon summary-violet"><MapPin size={18} /></span><div><small>Space utilization</small><strong>{totalCapacity ? Math.round(totalUsed / totalCapacity * 100) : 0}%</strong><span>{totalUsed.toLocaleString()} units in use</span></div></div><div className="warehouse-summary-card"><span className="summary-icon summary-amber"><Package size={18} /></span><div><small>Total allocations</small><strong>{totalAllocations} <small>SKUs</small></strong><span>Across all facilities</span></div></div></div>
    <Panel title="Warehouse directory" subtitle="Storage sites and current product allocations">
      <div className="table-toolbar"><label className="table-search"><Search size={16} /><input placeholder="Search warehouses..." value={query} onChange={(event) => setQuery(event.target.value)} /></label><span className="subtle-caption">Live capacity and allocation data</span></div>
      <DataTable columns={columns} rows={filtered} emptyMessage="No warehouse matches your search" />
      <div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{warehouses.length}</strong> facilities</span><span>{currency(products.reduce((sum, item) => sum + item.quantity * item.price, 0))} inventory value</span></div>
    </Panel>
    <div className="warehouse-cards">{warehouses.map((item) => { const utilization = item.capacity ? Math.round(item.used / item.capacity * 100) : 0; return <article className="warehouse-detail-card" key={item.id}><div className="warehouse-card-top"><span className="warehouse-icon"><Warehouse size={19} /></span><span className="status-badge status-active">Operational</span></div><h3>{item.name}</h3><p><MapPin size={14} />{item.location}</p><div className="warehouse-card-stat"><span>Capacity utilization</span><strong>{utilization}%</strong></div><div className="utilization-track large"><span style={{ width: `${utilization}%` }} /></div><div className="warehouse-card-foot"><span>{item.used.toLocaleString()} / {item.capacity.toLocaleString()} units</span><span>{item.products} SKUs</span></div></article> })}</div>
  </>
}
