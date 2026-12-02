import { useEffect, useState } from 'react'
import { Bell, Building2, Check, CircleUserRound, LockKeyhole, Save, SlidersHorizontal } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import { useAuth } from '../hooks/AuthContext'
import { useWorkspaceData } from '../hooks/WorkspaceDataContext'
import { api } from '../services/api'

const initialSettings = {
  profile: { fullName: '', email: '' },
  business: { name: '', industry: 'Retail & distribution', email: '', country: 'United States', currency: 'USD' },
  preferences: {
    defaultWarehouse: '',
    language: 'en-US',
    timezone: 'America/Los_Angeles',
    dateFormat: 'MM/DD/YYYY',
    lowStock: true,
    orderUpdates: true,
    deliveryDelays: true,
    weeklyDigest: false,
  },
}

export default function SettingsPage() {
  const { user, updateUser } = useAuth()
  const { warehouses } = useWorkspaceData()
  const canManageBusiness = ['Admin', 'Manager'].includes(user.role)
  const [activeSection, setActiveSection] = useState('profile')
  const [settings, setSettings] = useState(initialSettings)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saved, setSaved] = useState(false)
  const sections = [
    { id: 'profile', label: 'Profile information', icon: CircleUserRound },
    { id: 'business', label: 'Business information', icon: Building2 },
    { id: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
    { id: 'notifications', label: 'Notifications', icon: Bell },
  ]

  useEffect(() => {
    let active = true
    api.get('/settings')
      .then(({ data }) => { if (active) setSettings((current) => ({ ...current, ...data.settings })) })
      .catch((requestError) => { if (active) setLoadError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  function updateSection(section, key, value) {
    setSettings((current) => ({ ...current, [section]: { ...current[section], [key]: value } }))
    setSaved(false)
  }

  async function saveSettings(event) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      const updates = {
        profile: settings.profile,
        preferences: settings.preferences,
        ...(canManageBusiness ? { business: settings.business } : {}),
      }
      const { data } = await api.patch('/settings', updates)
      setSettings((current) => ({ ...current, ...data.settings }))
      updateUser(data.settings.profile)
      setSaved(true)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  const profile = settings.profile
  const business = settings.business
  const preferences = settings.preferences
  const initials = profile.fullName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'SW'

  return <>
    <PageHeader eyebrow="WORKSPACE / CONFIGURATION" title="Settings" description="Manage your profile, business details, and workspace preferences." />
    {error && <div className="form-message" role="alert">{error}</div>}
    {loading ? <div className="form-message" role="status">Loading saved settings…</div> : loadError ? <div className="form-message" role="alert">Unable to load saved settings: {loadError} <button type="button" className="text-button" onClick={() => window.location.reload()}>Retry</button></div> : <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">{sections.map((section) => { const Icon = section.icon; return <button key={section.id} onClick={() => setActiveSection(section.id)} className={activeSection === section.id ? 'selected' : ''}><Icon size={17} />{section.label}</button> })}<div className="settings-nav-note"><LockKeyhole size={15} /><span>Settings are stored in your StockWise workspace.</span></div></nav>
      <form className="settings-content" onSubmit={saveSettings}>
        {activeSection === 'profile' && <>
          <div className="settings-section-head"><div className="settings-section-icon"><CircleUserRound size={18} /></div><div><h2>Profile information</h2><p>Update your personal details and account profile.</p></div></div>
          <div className="profile-photo-row"><div className="user-avatar profile-avatar">{initials}</div><div><strong>{profile.fullName}</strong><span>{user.role} · StockWise workspace</span></div></div>
          <div className="settings-fields"><label className="field-wide">Full name<input value={profile.fullName} onChange={(event) => updateSection('profile', 'fullName', event.target.value)} minLength={2} required /></label><label className="field-wide">Email address<input type="email" value={profile.email} onChange={(event) => updateSection('profile', 'email', event.target.value)} required /></label><label>Role<input value={user.role} readOnly /></label></div>
        </>}
        {activeSection === 'business' && <>
          <div className="settings-section-head"><div className="settings-section-icon"><Building2 size={18} /></div><div><h2>Business information</h2><p>Configure your business identity and default locale.</p></div></div>
          <div className="settings-fields"><label className="field-wide">Business name<input value={business.name} onChange={(event) => updateSection('business', 'name', event.target.value)} readOnly={!canManageBusiness} required /></label><label>Industry<select value={business.industry} onChange={(event) => updateSection('business', 'industry', event.target.value)} disabled={!canManageBusiness}><option>Retail & distribution</option><option>Manufacturing</option><option>Wholesale</option><option>Other</option></select></label><label>Business email<input type="email" value={business.email} onChange={(event) => updateSection('business', 'email', event.target.value)} readOnly={!canManageBusiness} /></label><label>Country/region<select value={business.country} onChange={(event) => updateSection('business', 'country', event.target.value)} disabled={!canManageBusiness}><option>United States</option><option>Canada</option><option>United Kingdom</option></select></label><label>Currency<select value={business.currency} onChange={(event) => updateSection('business', 'currency', event.target.value)} disabled={!canManageBusiness}><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option><option value="GBP">GBP — Pound Sterling</option></select></label></div>
        </>}
        {activeSection === 'preferences' && <>
          <div className="settings-section-head"><div className="settings-section-icon"><SlidersHorizontal size={18} /></div><div><h2>Workspace preferences</h2><p>Set the defaults used across your StockWise workspace.</p></div></div>
          <div className="settings-fields"><label>Default warehouse<select value={preferences.defaultWarehouse || ''} onChange={(event) => updateSection('preferences', 'defaultWarehouse', event.target.value)}><option value="">No default</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.name}>{warehouse.name}</option>)}</select></label><label>Display language<select value={preferences.language} onChange={(event) => updateSection('preferences', 'language', event.target.value)}><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option></select></label><label>Time zone<select value={preferences.timezone} onChange={(event) => updateSection('preferences', 'timezone', event.target.value)}><option value="America/Los_Angeles">Pacific Time (PT)</option><option value="America/Denver">Mountain Time (MT)</option><option value="America/Chicago">Central Time (CT)</option></select></label><label>Date format<select value={preferences.dateFormat} onChange={(event) => updateSection('preferences', 'dateFormat', event.target.value)}><option>MM/DD/YYYY</option><option>DD/MM/YYYY</option><option>YYYY-MM-DD</option></select></label></div>
        </>}
        {activeSection === 'notifications' && <>
          <div className="settings-section-head"><div className="settings-section-icon"><Bell size={18} /></div><div><h2>Notification settings</h2><p>Choose which operational updates appear in your inbox.</p></div></div>
          <div className="preference-list">{[['lowStock', 'Low stock alerts', 'When products reach their reorder level.'], ['orderUpdates', 'Purchase order updates', 'When an order changes status.'], ['deliveryDelays', 'Delivery delays', 'When an expected delivery is overdue.'], ['weeklyDigest', 'Weekly operations summary', 'A weekly overview of inventory and sales.']].map(([key, title, description]) => <div className="preference-row" key={key}><div><strong>{title}</strong><span>{description}</span></div><button type="button" role="switch" aria-checked={preferences[key]} aria-label={title} className={`toggle-switch ${preferences[key] ? 'toggle-on' : ''}`} onClick={() => updateSection('preferences', key, !preferences[key])}><i /></button></div>)}</div>
        </>}
        <div className="settings-form-footer"><span>{saved && <><Check size={15} /> Settings saved.</>}</span><button type="submit" className="button button-primary" disabled={saving}><Save size={16} /> {saving ? 'Saving…' : 'Save changes'}</button></div>
      </form>
    </div>}
  </>
}
