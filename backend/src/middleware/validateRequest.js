import { HttpError } from '../utils/HttpError.js'

export function validateRequest(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source])
    if (!result.success) {
      next(new HttpError(400, 'VALIDATION_ERROR', 'Request validation failed.', result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))))
      return
    }
    req.validated = { ...(req.validated || {}), [source]: result.data }
    next()
  }
}
