import { HttpError } from '../utils/HttpError.js'

export function notFound(req, res, next) {
  next(new HttpError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} was not found.`))
}
