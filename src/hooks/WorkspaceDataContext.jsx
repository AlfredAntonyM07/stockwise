import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '../services/api'
import { useAuth } from './AuthContext'

const WorkspaceDataContext = createContext(null)

async function loadAll(path) {
  const rows = []
  let page = 1
  let totalPages = 1
  do {
    const response = await api.get(`${path}?page=${page}&limit=100`)
    rows.push(...response.data)
    totalPages = response.meta?.totalPages || 1
    page += 1
  } while (page <= totalPages)
  return rows
}

export function WorkspaceDataProvider({ children }) {
  const { user } = useAuth()
  const [products, setProducts] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [sales, setSales] = useState([])
  const [notifications, setNotifications] = useState([])
  const [dashboard, setDashboard] = useState(null)
  const [business, setBusiness] = useState(null)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const refresh = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setLoadError('')
    try {
      const [productRows, supplierRows, purchaseRows, warehouseRows, salesRows, notificationResponse, dashboardResponse, settingsResponse] = await Promise.all([
        loadAll('/products'),
        loadAll('/suppliers'),
        loadAll('/purchase-orders'),
        loadAll('/warehouses'),
        loadAll('/sales-orders'),
        api.get('/notifications'),
        api.get('/reports/dashboard'),
        api.get('/settings'),
      ])
      setProducts(productRows)
      setSuppliers(supplierRows)
      setPurchaseOrders(purchaseRows)
      setWarehouses(warehouseRows)
      setSales(salesRows)
      setNotifications(notificationResponse.data)
      setDashboard(dashboardResponse.data)
      setBusiness(settingsResponse.data.settings.business)
    } catch (error) {
      setLoadError(error.message)
      throw error
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    if (user) {
      refresh().catch((error) => console.error('Unable to load StockWise workspace data.', error))
      return
    }
    setProducts([])
    setSuppliers([])
    setPurchaseOrders([])
    setWarehouses([])
    setSales([])
    setNotifications([])
    setDashboard(null)
    setBusiness(null)
    setLoadError('')
  }, [user, refresh])

  const saveProduct = useCallback(async (values) => {
    const payload = { ...values }
    const { id } = payload
    delete payload.id
    delete payload.status
    const response = id
      ? await api.patch(`/products/${id}`, payload)
      : await api.post('/products', payload)
    const product = response.data
    setProducts((current) => id
      ? current.map((item) => item.id === product.id ? product : item)
      : [product, ...current])
    refresh().catch((error) => console.error('Unable to refresh products after saving.', error))
    return product
  }, [refresh])

  const deleteProduct = useCallback(async (id) => {
    await api.delete(`/products/${id}`)
    setProducts((current) => current.filter((item) => item.id !== id))
    refresh().catch((error) => console.error('Unable to refresh products after deletion.', error))
  }, [refresh])

  const saveSupplier = useCallback(async (values) => {
    const payload = { ...values }
    const { id } = payload
    delete payload.id
    delete payload.products
    const response = id
      ? await api.patch(`/suppliers/${id}`, payload)
      : await api.post('/suppliers', payload)
    const supplier = response.data
    setSuppliers((current) => id
      ? current.map((item) => item.id === supplier.id ? supplier : item)
      : [supplier, ...current])
    refresh().catch((error) => console.error('Unable to refresh suppliers after saving.', error))
    return supplier
  }, [refresh])

  const deleteSupplier = useCallback(async (id) => {
    await api.delete(`/suppliers/${id}`)
    setSuppliers((current) => current.filter((item) => item.id !== id))
    refresh().catch((error) => console.error('Unable to refresh suppliers after deletion.', error))
  }, [refresh])

  const createPurchaseOrder = useCallback(async (values) => {
    const response = await api.post('/purchase-orders', values)
    setPurchaseOrders((current) => [response.data, ...current])
    refresh().catch((error) => console.error('Unable to refresh purchase orders after creation.', error))
    return response.data
  }, [refresh])

  const updatePurchaseOrderStatus = useCallback(async (id, status) => {
    const response = await api.patch(`/purchase-orders/${id}/status`, { status })
    setPurchaseOrders((current) => current.map((order) => order.id === id ? response.data : order))
    refresh().catch((error) => console.error('Unable to refresh purchase orders after status update.', error))
    return response.data
  }, [refresh])

  const updateSalesOrderStatus = useCallback(async (id, status) => {
    const response = await api.patch(`/sales-orders/${id}/status`, { status })
    setSales((current) => current.map((order) => order.id === id ? response.data : order))
    refresh().catch((error) => console.error('Unable to refresh sales orders after status update.', error))
    return response.data
  }, [refresh])

  const markNotificationRead = useCallback(async (id) => {
    const response = await api.patch(`/notifications/${id}/read`, {})
    setNotifications((current) => current.map((item) => item.id === id ? response.data : item))
  }, [])

  const markAllNotificationsRead = useCallback(async () => {
    await api.patch('/notifications/read-all', {})
    setNotifications((current) => current.map((item) => ({ ...item, read: true })))
  }, [])

  const loadReport = useCallback(async (path, range = {}) => {
    const query = new URLSearchParams(Object.entries(range).filter(([, value]) => value))
    const serializedQuery = query.toString()
    const suffix = serializedQuery ? `?${serializedQuery}` : ''
    const response = await api.get(`/reports/${path}${suffix}`)
    return response.data
  }, [])

  const value = useMemo(() => ({
    products, suppliers, purchaseOrders, warehouses, sales, notifications, dashboard, business,
    search, setSearch, loading, loadError, refresh,
    saveProduct, deleteProduct, saveSupplier, deleteSupplier,
    createPurchaseOrder, updatePurchaseOrderStatus, updateSalesOrderStatus,
    markNotificationRead, markAllNotificationsRead, loadReport,
  }), [
    products, suppliers, purchaseOrders, warehouses, sales, notifications, dashboard, business,
    search, loading, loadError, refresh, saveProduct, deleteProduct,
    saveSupplier, deleteSupplier, createPurchaseOrder, updatePurchaseOrderStatus,
    updateSalesOrderStatus, markNotificationRead, markAllNotificationsRead, loadReport,
  ])
  return <WorkspaceDataContext.Provider value={value}>{children}</WorkspaceDataContext.Provider>
}

export function useWorkspaceData() {
  const context = useContext(WorkspaceDataContext)
  if (!context) throw new Error('useWorkspaceData must be used within WorkspaceDataProvider')
  return context
}
