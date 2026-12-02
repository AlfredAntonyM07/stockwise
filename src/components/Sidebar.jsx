import { NavLink } from 'react-router-dom'
import {
  Activity, Bell, ChevronLeft, ClipboardList, LayoutDashboard, Package,
  Settings, ShoppingCart, Truck, Warehouse, X,
} from 'lucide-react'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { useAuth } from '../hooks/AuthContext'
import brandMark from '../assets/stockwise-mark.svg'

const primaryLinks = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/inventory', label: 'Inventory', icon: Package },
  { to: '/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList },
  { to: '/warehouses', label: 'Warehouses', icon: Warehouse },
  { to: '/sales', label: 'Sales & Orders', icon: ShoppingCart },
]

const secondaryLinks = [
  { to: '/reports', label: 'Reports & Analytics', icon: Activity },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export default function Sidebar({ open, onClose }) {
  const { products, notifications, business } = useWorkspaceData()
  const { user } = useAuth()
  const healthyProducts = products.filter((product) => product.status === 'In stock').length
  const inventoryHealth = products.length ? Math.round(healthyProducts / products.length * 100) : 0
  const lowStockCount = products.filter((product) => product.status !== 'In stock').length
  const unreadCount = notifications.filter((item) => !item.read).length
  const initials = user?.fullName?.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'SW'
  const links = primaryLinks.map((item) => item.to === '/inventory' ? { ...item, badge: lowStockCount ? String(lowStockCount) : undefined } : item)
  const insights = secondaryLinks.map((item) => item.to === '/notifications' ? { ...item, badge: unreadCount ? String(unreadCount) : undefined } : item)
  return (
    <>
      {open && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><img src={brandMark} alt="" /></div>
          <div className="brand-copy"><strong>stockwise</strong><span>INVENTORY INTELLIGENCE</span></div>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={onClose}><X size={19} /></button>
        </div>
        <div className="workspace-switcher">
          <div className="workspace-avatar">A</div>
          <div><strong>{business?.name || 'Business workspace'}</strong><span>Business workspace</span></div>
          <ChevronLeft className="workspace-chevron" size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {links.map((item) => <NavItem key={item.to} item={item} onClose={onClose} />)}
        </nav>
        <div className="nav-label insights-label">INSIGHTS</div>
        <nav className="side-nav" aria-label="Insights navigation">
          {insights.map((item) => <NavItem key={item.to} item={item} onClose={onClose} />)}
        </nav>
        <div className="sidebar-bottom">
          <div className="plan-card">
            <div className="plan-heading"><span>Inventory health · {inventoryHealth}%</span><span className="health-dot" /> </div>
            <strong>Looking good</strong>
            <div className="health-track"><span style={{ width: `${inventoryHealth}%` }} /></div>
            <small>{healthyProducts} of {products.length} products are well stocked</small>
          </div>
          <div className="sidebar-user">
            <div className="user-avatar">{initials}</div>
            <div className="sidebar-user-info"><strong>{user?.fullName}</strong><span>{user?.role}</span></div>
            <span className="user-menu-dot">•••</span>
          </div>
        </div>
      </aside>
    </>
  )
}

function NavItem({ item, onClose }) {
  const Icon = item.icon
  return (
    <NavLink to={item.to} onClick={onClose} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
      <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
      {item.badge && <span className="nav-badge">{item.badge}</span>}
    </NavLink>
  )
}
