import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { publicUser } from '../utils/publicUser.js'

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
}).strict()

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12).max(128),
}).strict()

export function createAuthRouter({ store, config }) {
  const router = Router()
  const requireAuth = authenticate({ store, config })

  router.post('/login', validateRequest(loginSchema), async (req, res) => {
    const { email, password } = req.validated.body
    const [rows] = await store.execute(
      `SELECT u.id, u.email, u.password_hash AS passwordHash, u.full_name AS fullName,
              r.name AS role, u.active, u.token_version AS tokenVersion, u.created_at AS createdAt
       FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = ? LIMIT 1`,
      [email.trim().toLowerCase()],
    )
    const user = rows[0]
    const matches = await bcrypt.compare(password, user?.passwordHash || store.dummyPasswordHash)
    if (!user || !matches || !user.active) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
    }

    user.id = Number(user.id)
    user.tokenVersion = Number(user.tokenVersion)
    user.active = Boolean(user.active)
    const accessToken = jwt.sign(
      { role: user.role, tokenVersion: user.tokenVersion },
      config.JWT_SECRET,
      { algorithm: 'HS256', subject: String(user.id), expiresIn: config.JWT_EXPIRES_IN },
    )
    res.json({
      data: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: config.JWT_EXPIRES_IN,
        user: publicUser(user),
      },
    })
  })

  router.get('/me', requireAuth, (req, res) => {
    res.json({ data: { user: publicUser(req.user) } })
  })

  router.post('/change-password', requireAuth, validateRequest(changePasswordSchema), async (req, res) => {
    const { currentPassword, newPassword } = req.validated.body
    if (!await bcrypt.compare(currentPassword, req.user.passwordHash)) {
      throw new HttpError(400, 'CURRENT_PASSWORD_INVALID', 'Current password is incorrect.')
    }
    if (currentPassword === newPassword) {
      throw new HttpError(400, 'PASSWORD_UNCHANGED', 'New password must be different from the current password.')
    }
    const passwordHash = await bcrypt.hash(newPassword, config.BCRYPT_ROUNDS)
    await store.execute('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [passwordHash, req.user.id])
    res.json({ data: { message: 'Password changed. Sign in again to start a new session.' } })
  })

  return router
}
