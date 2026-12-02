import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { createApp } from './app.js'
import { loadConfig } from './config/env.js'
import { bootstrapAdmin, createPool, verifyDatabase } from './store/mysqlStore.js'

const config = loadConfig()
const store = createPool(config)
await verifyDatabase(store)
await bootstrapAdmin(store, config)
store.dummyPasswordHash = await bcrypt.hash('not-a-real-stockwise-password', config.BCRYPT_ROUNDS)
const app = createApp({ store, config })
const server = app.listen(config.PORT, () => {
  console.log(`StockWise API listening on port ${config.PORT} (${config.NODE_ENV})`)
})

function shutdown(signal) {
  console.log(`${signal} received; closing HTTP server.`)
  server.close((error) => {
    if (error) {
      console.error('Failed to close HTTP server cleanly.', error)
      store.end().finally(() => { process.exitCode = 1 })
      return
    }
    store.end().then(() => { process.exitCode = 0 }).catch((closeError) => {
      console.error('Failed to close database pool cleanly.', closeError)
      process.exitCode = 1
    })
  })
}

process.once('SIGINT', () => shutdown('SIGINT'))
process.once('SIGTERM', () => shutdown('SIGTERM'))
