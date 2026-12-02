import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { api, clearAccessToken, getAccessToken, saveAccessToken } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  const logout = useCallback(() => {
    clearAccessToken()
    setUser(null)
    setAuthError('')
  }, [])

  useEffect(() => {
    let active = true
    const token = getAccessToken()
    if (!token) {
      setLoading(false)
      return () => { active = false }
    }

    api.get('/auth/me')
      .then(({ data }) => { if (active) setUser(data.user) })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) logout()
        else setAuthError(error.message)
      })
      .finally(() => { if (active) setLoading(false) })

    function handleUnauthorized() { logout() }
    window.addEventListener('stockwise:unauthorized', handleUnauthorized)
    return () => {
      active = false
      window.removeEventListener('stockwise:unauthorized', handleUnauthorized)
    }
  }, [logout])

  const login = useCallback(async (email, password, remember) => {
    const result = await api.post('/auth/login', { email, password }, { auth: false })
    saveAccessToken(result.data.accessToken, remember)
    setUser(result.data.user)
    setAuthError('')
    return result.data.user
  }, [])

  const updateUser = useCallback((updates) => {
    setUser((current) => current ? { ...current, ...updates } : current)
  }, [])

  const value = useMemo(() => ({ user, loading, authError, login, logout, updateUser }), [user, loading, authError, login, logout, updateUser])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}

export function RequireAuth({ children }) {
  const { user, loading, authError } = useAuth()
  const location = useLocation()
  if (loading) return <div className="route-loading">Checking your session…</div>
  if (authError) return <div className="route-loading" role="alert">Unable to verify your session: {authError} <button className="button button-secondary" onClick={() => window.location.reload()}>Retry</button></div>
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}
