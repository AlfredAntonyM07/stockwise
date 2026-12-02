import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { HttpError } from '../utils/HttpError.js'
import { listNotifications } from '../store/mysqlStore.js'

const notificationFilterSchema = z.object({
  unread: z.enum(['true', 'false']).optional(),
  kind: z.string().trim().min(1).max(60).optional(),
}).strict()

function validId(id) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, 'INVALID_ID', 'A valid notification id is required.')
  return parsed
}

export function createNotificationsRouter({ store, config }) {
  const router = Router()
  router.use(authenticate({ store, config }))

  router.get('/', validateRequest(notificationFilterSchema, 'query'), async (req, res) => {
    const { unread, kind } = req.validated.query
    let items = await listNotifications(store, req.user.id)
    if (unread !== undefined) items = items.filter((item) => item.read === (unread === 'false'))
    if (kind) items = items.filter((item) => item.kind.toLowerCase() === kind.toLowerCase())
    res.json({ data: items, meta: { total: items.length, unread: items.filter((item) => !item.read).length } })
  })

  router.patch('/read-all', async (req, res) => {
    const [[count]] = await store.execute('SELECT COUNT(*) AS total FROM notifications')
    await store.execute(
      `INSERT IGNORE INTO notification_reads (notification_id, user_id)
       SELECT id, ? FROM notifications`,
      [req.user.id],
    )
    res.json({ data: { updated: Number(count.total) } })
  })

  router.patch('/:id/read', async (req, res) => {
    const id = validId(req.params.id)
    const [result] = await store.execute(
      'INSERT IGNORE INTO notification_reads (notification_id, user_id) SELECT id, ? FROM notifications WHERE id = ?',
      [req.user.id, id],
    )
    if (!result.affectedRows) {
      const [rows] = await store.execute('SELECT id FROM notifications WHERE id = ? LIMIT 1', [id])
      if (!rows.length) throw new HttpError(404, 'NOTIFICATION_NOT_FOUND', 'Notification was not found.')
    }
    const notification = (await listNotifications(store, req.user.id)).find((item) => Number(item.id) === id)
    res.json({ data: notification })
  })

  return router
}
