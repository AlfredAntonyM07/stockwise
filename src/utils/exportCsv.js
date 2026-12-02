export function exportCsv(filename, rows, columns) {
  const escapeValue = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`
  const content = [
    columns.map((column) => escapeValue(column.label)).join(','),
    ...rows.map((row) => columns.map((column) => escapeValue(column.value ? column.value(row) : row[column.key])).join(',')),
  ].join('\r\n')
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const currency = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(Number(value) || 0)
