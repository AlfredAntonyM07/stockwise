export function stockStatus(product) {
  if (product.quantity <= 0) return 'Out of stock'
  if (product.quantity <= product.reorderLevel) return 'Low stock'
  return 'In stock'
}

export function updateStockStatus(product) {
  product.status = stockStatus(product)
  return product
}
