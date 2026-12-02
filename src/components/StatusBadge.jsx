export default function StatusBadge({ children }) {
  const normalized = String(children).toLowerCase().replace(/[\s-]+/g, '-')
  return <span className={`status-badge status-${normalized}`}>{children}</span>
}
