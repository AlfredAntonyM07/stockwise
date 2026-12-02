import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react'

export default function DataTable({ columns, rows, rowKey = 'id', emptyMessage = 'No records found', onRowClick }) {
  const [sort, setSort] = useState({ key: '', direction: 'asc' })
  const sortedRows = useMemo(() => {
    if (!sort.key) return rows
    return [...rows].sort((a, b) => {
      const left = a[sort.key] ?? ''
      const right = b[sort.key] ?? ''
      const result = typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' })
      return sort.direction === 'asc' ? result : -result
    })
  }, [rows, sort])

  function toggleSort(key) {
    setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }))
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead><tr>{columns.map((column) => <th key={column.key} className={column.className || ''}>
          {column.sortable === false ? column.label : (
            <button className="sort-button" onClick={() => toggleSort(column.key)}>
              {column.label}
              {sort.key !== column.key ? <ArrowUpDown size={12} /> : sort.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
            </button>
          )}
        </th>)}</tr></thead>
        <tbody>
          {sortedRows.map((row) => <tr key={row[rowKey]} className={onRowClick ? 'clickable-row' : ''} onClick={() => onRowClick?.(row)}>
            {columns.map((column) => <td key={column.key} className={column.className || ''}>{column.render ? column.render(row) : row[column.key]}</td>)}
          </tr>)}
          {sortedRows.length === 0 && <tr><td className="empty-table" colSpan={columns.length}><Search size={20} /><span>{emptyMessage}</span></td></tr>}
        </tbody>
      </table>
    </div>
  )
}
