import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import brandMark from '../assets/stockwise-mark.svg'
import { useAuth } from '../hooks/AuthContext'

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  const { login } = useAuth()

  async function handleSubmit(event) {
    event.preventDefault()
    setMessage('')
    setSubmitting(true)
    try {
      await login(email.trim(), password, remember)
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true })
    } catch (error) {
      setMessage(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-brand-panel">
        <Link to="/dashboard" className="login-brand"><span className="brand-mark"><img src={brandMark} alt="" /></span><strong>stockwise</strong></Link>
        <div className="login-pitch">
          <span className="pitch-eyebrow">INVENTORY, IN FOCUS</span>
          <h1>Clarity for every<br />move you make.</h1>
          <p>Bring your inventory, suppliers, and operations together in one intelligent workspace.</p>
          <div className="pitch-stat-row"><div><strong>18.4k</strong><span>units in motion</span></div><i /><div><strong>99.2%</strong><span>order accuracy</span></div></div>
        </div>
        <div className="login-panel-footer"><ShieldCheck size={16} /><span>Secure workspace for your business</span><span>© 2025 StockWise</span></div>
        <div className="login-grid-decoration" />
      </section>
      <section className="login-form-panel">
        <div className="login-mobile-brand"><span className="brand-mark"><img src={brandMark} alt="" /></span><strong>stockwise</strong></div>
        <div className="login-form-wrap">
          <div className="login-heading"><span className="demo-pill">SECURE ACCESS</span><h2>Welcome back</h2><p>Sign in to your StockWise workspace.</p></div>
          <form onSubmit={handleSubmit} className="login-form">
            <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" required /></label>
            <label>Password<div className="password-field"><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            <div className="login-options"><label className="checkbox-label"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Remember me</label><button type="button" className="text-button" onClick={() => setMessage('Password recovery is not configured. Contact your StockWise administrator.')}>Forgot password?</button></div>
            {message && <div className="form-message" role="alert">{message}</div>}
            <button className="button button-primary login-submit" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} /></button>
          </form>
          <p className="login-disclaimer">Use the account credentials configured for your StockWise workspace.</p>
        </div>
        <div className="login-copyright">StockWise · Inventory &amp; Supply Chain Intelligence</div>
      </section>
    </main>
  )
}
