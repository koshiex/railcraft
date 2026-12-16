import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { z } from 'zod'
import { catalog, presets, MODEL } from './catalog.js'
import { Pool, problem } from './pool.js'
import { createShowcase } from './showcase.js'
import { prepareRank } from './model.js'
import { trialsSchema, attemptSchema } from './trials.js'
import { validateProfile, parse, InputError, memberSchema } from '../shared/schema.js'
const types = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
}
const limit = 1024 * 1024
const catalogData = JSON.stringify({ catalog, presets })
const packed = gzipSync(catalogData)
const actions = {
  trials: trialsSchema,
  attempt: attemptSchema,
  bases: z.strictObject({
    profile: z.unknown(),
    slot: z.number().int().min(0).max(3),
    cones: z.array(memberSchema.shape.lightcone).min(1).max(128),
  }),
  panel: z.strictObject({ profile: z.unknown(), slot: z.number().int().min(0).max(3) }),
  showcase: z.strictObject({
    uid: z.string().regex(/^[1-9][0-9]{8}$/, 'Введите 9 цифр UID Honkai: Star Rail.'),
  }),
  simulate: z.strictObject({ profile: z.unknown() }),
  clear: z.strictObject({ profile: z.unknown() }),
  weights: z.strictObject({ profile: z.unknown(), slot: z.number().int().min(0).max(3) }),
  rank: z.strictObject({
    profile: z.unknown(),
    slot: z.number().int().min(0).max(3),
    variants: z.array(z.unknown()).min(1).max(128),
    mode: z.enum(['gear', 'lineup', 'party']).optional(),
  }),
}
function acceptsGzip(req) {
  const choices = (req.headers['accept-encoding'] || '').split(',')
  return choices.some((item) => {
    const match = /^\s*gzip\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(item)
    return match && Number(match[1] ?? 1) > 0
  })
}
function encode(res, body) {
  res.setHeader('Vary', 'Accept-Encoding')
  if (body.length < 16384 || !acceptsGzip(res.req)) return body
  res.setHeader('Content-Encoding', 'gzip')
  return gzipSync(body, { level: 1 })
}
function json(res, status, data) {
  const bytes = encode(res, JSON.stringify(data))
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(bytes)
}
async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw problem(415, 'Нужен JSON.')
  if (
    req.headers.origin &&
    req.headers.origin !== 'http://' + req.headers.host &&
    req.headers.origin !== 'https://' + req.headers.host
  )
    throw problem(403, 'Запрос разрешён только с сайта приложения.')
  if (Number(req.headers['content-length']) > limit) throw problem(413, 'Запрос больше 1 МиБ.')
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) {
      req.resume()
      throw problem(413, 'Запрос больше 1 МиБ.')
    }
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw problem(400, 'Не удалось прочитать JSON.')
  }
}
const appFile =
  /^\/(?:index\.html|railcraft-hoyolab\.zip|mark\.svg|avatars\/\d{4}\.png|assets\/[\w.-]+|licenses\/[a-z0-9-]+\.txt)$/
const artFile =
  /^\/art\/(?:path\/[A-Z][a-z]+|cone\/\d{5}|relic\/\d{3}(?:-[a-z]+)?|skill\/\d{4}-[A-Za-z0-9]+)\.png$/
async function files(path, res) {
  if (path === '/') path = '/index.html'
  if ((!appFile.test(path) && !artFile.test(path)) || !Object.hasOwn(types, extname(path)))
    throw problem(404, 'Файл не найден.')
  let bytes
  try {
    bytes = await readFile(new URL('../dist' + path, import.meta.url))
  } catch {
    throw problem(404, 'Нет файла приложения. Сначала выполните npm run build.')
  }
  if (['.js', '.css', '.txt'].includes(extname(path))) bytes = encode(res, bytes)
  res.writeHead(200, {
    'Content-Type': types[extname(path)],
    'Cache-Control': path.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
  })
  res.end(bytes)
}
export function createApp(options = {}) {
  const pool = new Pool(options)
  const showcase = createShowcase(catalog, options.showcase)
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    try {
      const path = req.url.split('?')[0]
      if (req.method === 'GET' && path === '/api/health')
        return json(res, 200, { ok: true, model: MODEL, snapshot: catalog.snapshot })
      if (req.method === 'GET' && path === '/api/catalog') {
        const gzip = acceptsGzip(req)
        if (gzip) res.setHeader('Content-Encoding', 'gzip')
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-cache',
          Vary: 'Accept-Encoding',
        })
        return res.end(gzip ? packed : catalogData)
      }
      if (!path.startsWith('/api/') && req.method === 'GET') {
        if (options.vite) return options.vite.middlewares(req, res)
        return await files(path, res)
      }
      const op = path.slice(5)
      if (req.method !== 'POST' || !path.startsWith('/api/') || !Object.hasOwn(actions, op))
        throw problem(404, 'Неизвестный метод.')
      const input = parse(actions[op], await body(req))
      if (op === 'showcase') return json(res, 200, await showcase(input.uid))
      const payload =
        op === 'rank'
          ? prepareRank(input.profile, input.slot, input.variants, input.mode)
          : { ...input, profile: validateProfile(input.profile, catalog) }
      if ((op === 'weights' || op === 'panel' || op === 'bases') && !payload.profile.team[input.slot])
        throw new InputError('Выберите героя из отряда.')
      const controller = new AbortController()
      res.once('close', () => {
        if (!res.writableEnded) controller.abort()
      })
      const result = await pool.run(op, payload, controller.signal)
      json(res, 200, result)
    } catch (err) {
      if (res.destroyed || res.headersSent) return
      const status = err instanceof InputError ? 400 : (err.status ?? 500)
      if (status === 500) console.error('Request failed', err.name)
      json(res, status, { error: status === 500 ? 'Внутренняя ошибка расчёта.' : err.message })
    }
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  server.once('close', () => pool.close())
  return server
}
