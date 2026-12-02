import { ArrowDownRight, ArrowUpRight } from 'lucide-react'

export default function StatCard({ label, value, change, trend = 'up', icon: Icon, tone = 'blue', note }) {
  const isPositive = trend === 'up'
  return (
    <article className="stat-card">
      <div className="stat-top"><span>{label}</span><div className={`stat-icon icon-${tone}`}><Icon size={18} /></div></div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot">
        {change && <span className={`stat-change ${isPositive ? 'change-up' : 'change-down'}`}>{isPositive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{change}</span>}
        <span>{note || 'vs. last month'}</span>
      </div>
    </article>
  )
}
