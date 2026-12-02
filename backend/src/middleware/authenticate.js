import jwt from 'jsonwebtoken'
import { HttpError } from '../utils/HttpError.js'

export function authenticate({ store, config }) {
  return async (req, res, next) => {
    const authorization = req.get('authorization')
    if (!authorization?.startsWith('Bearer ')) {
      next(new HttpError(401, 'AUTHENTICATION_REQUIRED', 'A Bearer access token is required.'))
      return
    }
    let payload
    try {
      payload = jwt.verify(authorization.slice(7), config.JWT_SECRET, { algorithms: ['HS256'] })
    } catch {
      next(new HttpError(401, 'INVALID_TOKEN', 'The access token is invalid or expired.'))
      return
    }
    let user
    try {
      const [rows] = await store.execute(
        `SELECT u.id, u.email, u.password_hash AS passwordHash, u.full_name AS fullName,
                r.name AS role, u.active, u.token_version AS tokenVersion, u.created_at AS createdAt
         FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? LIMIT 1`,
        [payload.sub],
      )
      user = rows[0]
    } catch (error) {
      next(error)
      return
    }
    if (!user || !user.active || Number(user.tokenVersion) !== Number(payload.tokenVersion)) {
      next(new HttpError(401, 'INVALID_SESSION', 'The user session is no longer active.'))
      return
    }
    user.id = Number(user.id)
    user.tokenVersion = Number(user.tokenVersion)
    user.active = Boolean(user.active)
    req.user = user
    next()
  }
}
