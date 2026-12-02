import { HttpError } from '../utils/HttpError.js'

export function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      next(new HttpError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'))
      return
    }
    next()
  }
}
