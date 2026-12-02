import { useMemo, useState } from 'react'
import { AlertTriangle, Bell, Check, CheckCheck, Clock3, Package, ShoppingCart, Truck } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import StatusBadge from '../components/StatusBadge'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'

const alertIcons = { 'Low stock': Package, 'Out of stock': AlertTriangle, 'Delayed delivery': Truck, 'Pending order': ShoppingCart }
const alertTone = { 'Low stock': 'notice-amber', 'Out of stock': 'notice-red', 'Delayed delivery': 'notice-orange', 'Pending order': 'notice-blue' }

export default function NotificationsPage() {
  const { notifications: items, markNotificationRead, markAllNotificationsRead } = useWorkspaceData()
  const [filter, setFilter] = useState('All alerts')
  const [actionError, setActionError] = useState('')
  const visible = useMemo(() => items.filter((item) => filter === 'All alerts' || (filter === 'Unread' ? !item.read : item.kind === filter)), [items, filter])
  const unread = items.filter((item) => !item.read).length
  async function markAllRead() {
    setActionError('')
    try { await markAllNotificationsRead() } catch (error) { setActionError(error.message) }
  }
  async function markRead(id) {
    setActionError('')
    try { await markNotificationRead(id) } catch (error) { setActionError(error.message) }
  }
  return <>
    <PageHeader eyebrow="INSIGHTS / ALERTS" title="Notifications" description="Stay ahead of stock exceptions and supply chain updates."
      actions={<button className="button button-secondary" onClick={markAllRead}><CheckCheck size={16} /> Mark all as read</button>} />
    <div className="notification-overview"><div><span className="notification-main-icon"><Bell size={20} /></span><div><strong>{unread} unread alerts</strong><span>Across your inventory and purchasing activity</span></div></div><span className="demo-pill">LIVE ALERTS</span></div>
    {actionError && <div className="form-message" role="alert">{actionError}</div>}
    <section className="panel notification-panel">
      <div className="notification-toolbar"><div><h2>All notifications</h2><p>{visible.length} items require your attention</p></div><select aria-label="Filter notifications" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All alerts</option><option>Unread</option><option>Low stock</option><option>Out of stock</option><option>Delayed delivery</option><option>Pending order</option></select></div>
      <div className="notification-list">{visible.map((item) => {
        const Icon = alertIcons[item.kind] || Bell
        return <article className={`notification-item ${item.read ? 'is-read' : ''}`} key={item.id}>
          <div className={`notification-kind-icon ${alertTone[item.kind]}`}><Icon size={18} /></div>
          <div className="notification-content"><div className="notification-title"><strong>{item.title}</strong>{!item.read && <i />}</div><p>{item.text}</p><div className="notification-meta"><StatusBadge>{item.kind}</StatusBadge><span><Clock3 size={13} />{item.time}</span></div></div>
          {!item.read && <button className="mark-read-button" title="Mark as read" aria-label="Mark as read" onClick={() => markRead(item.id)}><Check size={16} /></button>}
        </article>
      })}{visible.length === 0 && <div className="empty-notifications"><CheckCheck size={22} /><strong>All caught up</strong><span>No notifications match this filter.</span></div>}</div>
      <div className="notification-footnote">Notifications are saved to your StockWise workspace.</div>
    </section>
  </>
}
