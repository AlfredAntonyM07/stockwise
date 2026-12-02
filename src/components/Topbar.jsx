import { useEffect, useRef } from 'react'
import { Bell, ChevronDown, Menu, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { useAuth } from '../hooks/AuthContext'

export default function Topbar({ onMenu }) {
  const { search, setSearch, notifications } = useWorkspaceData()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const searchInput = useRef(null)
  const initials = user?.fullName?.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'SW'
  const unreadCount = notifications.filter((item) => !item.read).length
  function signOut() {
    logout()
    navigate('/login', { replace: true })
  }
  useEffect(() => {
    function focusSearch(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInput.current?.focus()
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])
  return (
    <header className="topbar">
      <button className="icon-button menu-button" aria-label="Open navigation" onClick={onMenu}><Menu size={21} /></button>
      <label className="global-search">
        <Search size={17} />
        <input ref={searchInput} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search anything..." aria-label="Search all records" />
        <kbd>Ctrl K</kbd>
      </label>
      <div className="topbar-spacer" />
      <span className="role-pill"><span /> {user?.role}</span>
      <Link to="/notifications" className="icon-button notification-button" aria-label={`${unreadCount} unread notifications`}><Bell size={19} />{unreadCount > 0 && <i />}</Link>
      <div className="topbar-divider" />
      <button className="topbar-profile" aria-label="Sign out" title="Sign out" onClick={signOut}>
        <div className="user-avatar top-avatar">{initials}</div>
        <span><strong>{user?.fullName}</strong><small>{user?.role} · Sign out</small></span>
        <ChevronDown size={15} />
      </button>
    </header>
  )
}
