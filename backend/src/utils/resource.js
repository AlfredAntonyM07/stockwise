import { HttpError } from './HttpError.js'

export function getById(collection, id, label) {
  const parsedId = Number(id)
  if (!Number.isSafeInteger(parsedId) || parsedId < 1) {
    throw new HttpError(400, 'INVALID_ID', `A valid ${label} id is required.`)
  }
  const resource = collection.find((item) => item.id === parsedId)
  if (!resource) throw new HttpError(404, `${label.toUpperCase()}_NOT_FOUND`, `${label} was not found.`)
  return resource
}

export function ensureUnique(collection, field, value, label, exceptId) {
  const normalized = String(value).trim().toLowerCase()
  const duplicate = collection.some((item) => item.id !== exceptId && String(item[field]).trim().toLowerCase() === normalized)
  const codeLabel = label.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')
  if (duplicate) throw new HttpError(409, `${codeLabel}_ALREADY_EXISTS`, `A ${label.toLowerCase()} with this ${field} already exists.`)
}

export function createListSchema({ sortFields = [] } = {}) {
  return (req, res, next) => {
    const { search, category, status, stockStatus, sortBy, sortOrder, page, limit } = req.query
    const pageNumber = page === undefined ? 1 : Number(page)
    const pageSize = limit === undefined ? 50 : Number(limit)
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      next(new HttpError(400, 'INVALID_PAGINATION', 'page must be a positive integer and limit must be between 1 and 100.'))
      return
    }
    if (sortBy && !sortFields.includes(sortBy)) {
      next(new HttpError(400, 'INVALID_SORT_FIELD', `sortBy must be one of: ${sortFields.join(', ')}.`))
      return
    }
    if (sortOrder && !['asc', 'desc'].includes(String(sortOrder).toLowerCase())) {
      next(new HttpError(400, 'INVALID_SORT_ORDER', 'sortOrder must be asc or desc.'))
      return
    }
    req.listOptions = {
      search: typeof search === 'string' ? search.trim().toLowerCase() : '',
      category: typeof category === 'string' ? category.trim() : '',
      status: typeof status === 'string' ? status.trim() : '',
      stockStatus: typeof stockStatus === 'string' ? stockStatus.trim() : '',
      sortBy,
      sortOrder: String(sortOrder || 'asc').toLowerCase(),
      page: pageNumber,
      limit: pageSize,
    }
    next()
  }
}

export function filterAndPage(items, options, searchFields = []) {
  let filtered = items.filter((item) => {
    const matchesText = !options.search || searchFields.some((field) => String(item[field] ?? '').toLowerCase().includes(options.search))
    const matchesCategory = !options.category || item.category === options.category
    const matchesStatus = !options.status || item.status === options.status
    const matchesStock = !options.stockStatus || item.status === options.stockStatus
    return matchesText && matchesCategory && matchesStatus && matchesStock
  })
  if (options.sortBy) {
    const direction = options.sortOrder === 'desc' ? -1 : 1
    filtered = [...filtered].sort((a, b) => {
      const left = a[options.sortBy]
      const right = b[options.sortBy]
      const comparison = typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left ?? '').localeCompare(String(right ?? ''), undefined, { numeric: true, sensitivity: 'base' })
      return comparison * direction
    })
  }
  const total = filtered.length
  const offset = (options.page - 1) * options.limit
  return {
    data: filtered.slice(offset, offset + options.limit),
    meta: { page: options.page, limit: options.limit, total, totalPages: Math.ceil(total / options.limit) },
  }
}
