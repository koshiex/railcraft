import { createHmac, randomBytes } from 'node:crypto'
import { parseShowcase } from '../shared/showcase.js'
import { problem } from './pool.js'

// https://github.com/EnkaNetwork/API-docs/blob/master/api.md
// https://pkg.go.dev/github.com/kirinyoku/enkanetwork-go/client/hsr
const limit = 2 * 1024 * 1024
const unavailable = 'Не удалось загрузить витрину Enka.Network. Попробуйте позже или импортируйте файл JSON.'
const busy = 'Enka.Network ограничивает частоту запросов. Повторите попытку позже.'

async function readData(response) {
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 400) throw problem(400, 'Проверьте UID Honkai: Star Rail.')
    if (response.status === 404)
      throw problem(404, 'Витрина недоступна. Проверьте UID и настройки открытого профиля.')
    if (response.status === 429) throw problem(429, busy)
    throw problem(503, unavailable)
  }
  let size = 0
  const chunks = []
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > limit) throw problem(502, unavailable)
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createShowcase(
  catalog,
  { enabled = catalog.importByUid, fetchImpl = fetch, now = Date.now } = {},
) {
  // Only the sanitized inventory is cached. The opaque key cannot link
  // requests across restarts. No request can choose a host or follow redirects.
  const key = randomBytes(32)
  const cache = new Map()
  let active = null,
    next = 0
  async function load(uid, id) {
    try {
      const response = await fetchImpl('https://enka.network/api/hsr/uid/' + uid, {
        headers: {
          'User-Agent': 'Railcraft-HSR/0.1 (local character optimizer)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
      })
      const data = await readData(response)
      const inventory = parseShowcase(data, catalog)
      const ttl = Number.isSafeInteger(data.ttl) ? Math.min(3600, Math.max(1, data.ttl)) : 60
      const entry = { inventory, until: now() + ttl * 1000 }
      cache.set(id, entry)
      setTimeout(() => {
        if (cache.get(id) === entry) cache.delete(id)
      }, ttl * 1000).unref()
      return { inventory, ttl }
    } catch (e) {
      if (e.status === 429) next = now() + 60000
      if (e.status) throw e
      if (e.name === 'TimeoutError') throw problem(504, 'Enka.Network не ответила вовремя. Попробуйте позже.')
      throw problem(502, unavailable)
    }
  }
  return async (uid) => {
    if (!enabled) throw problem(403, 'Сервер запущен в автономном режиме. Импортируйте файл JSON.')
    const id = createHmac('sha256', key).update(uid).digest('hex')
    const hit = cache.get(id)
    if (hit && hit.until > now())
      return { inventory: hit.inventory, ttl: Math.ceil((hit.until - now()) / 1000) }
    if (hit) cache.delete(id)
    if (active?.id === id) return active.task
    if (active || next > now() || cache.size >= 32) throw problem(429, busy)
    next = now() + 1000
    active = { id, task: load(uid, id) }
    try {
      return await active.task
    } finally {
      active = null
    }
  }
}
