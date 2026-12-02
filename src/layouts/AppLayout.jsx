import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from '../components/Sidebar'
import Topbar from '../components/Topbar'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'

export default function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  const { loading, loadError, refresh } = useWorkspaceData()
  function retry() {
    refresh().catch((error) => console.error('Unable to reload StockWise workspace data.', error))
  }
  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="main-column">
        <Topbar onMenu={() => setSidebarOpen(true)} />
        <main className="page-main" key={location.pathname}>
          <div className="demo-banner"><span className="demo-pill">CONNECTED</span><span>Live business data from your StockWise workspace.</span></div>
          {loading && <div className="form-message" role="status">Loading business data…</div>}
          {loadError && <div className="form-message" role="alert">Unable to load workspace data: {loadError} <button type="button" className="text-button" onClick={retry}>Retry</button></div>}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
