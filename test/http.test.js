import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { createApp } from '../server/app.js'
import { presets } from '../server/catalog.js'
import { Pool } from '../server/pool.js'
const profile = presets[0].profile
let server, root
before(async () => {
  server = createApp({ size: 1 })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  root = 'http://127.0.0.1:' + server.address().port
})
after(() => server?.close())
const post = (url, obj, headers = {}) =>
  fetch(root + '/api/' + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof obj === 'string' ? obj : JSON.stringify(obj),
  })
test('healthy server returns the same result as CLI', async () => {
  assert.equal((await fetch(root + '/api/health')).status, 200)
  const data = await (await fetch(root + '/api/catalog')).json()
  assert.deepEqual(data.presets[0].profile, profile)
  const res = await post('simulate', { profile })
  assert.equal(res.status, 200)
  const cli = spawnSync(process.execPath, ['server/cli.js', '-'], {
    input: JSON.stringify(profile),
    encoding: 'utf8',
  })
  assert.equal(cli.status, 0, cli.stderr)
  assert.deepEqual(JSON.parse(cli.stdout), await res.json())
})
test('serves ranking and stat weights via worker pool', async () => {
  const [a, b] = await Promise.all([
    post('rank', { profile, slot: 0, variants: [profile.team[0]] }),
    post('weights', { profile, slot: 0 }),
  ])
  assert.equal((await a.json()).rows[1].delta, 0)
  assert.ok((await b.json()).rows.length >= 10)
})
test('negotiates gzip for the catalog and large reports and respects q=0', async () => {
  for (const encoding of ['gzip', 'br, gzip;q=0.7', 'identity', 'gzip; q=0, br', 'gzip;q=0.000, *;q=1']) {
    const headers = { 'Accept-Encoding': encoding }
    const responses = [
      await fetch(root + '/api/catalog', { headers }),
      await post('simulate', { profile }, headers),
    ]
    const wanted = ['gzip', 'br, gzip;q=0.7'].includes(encoding) ? 'gzip' : null
    for (const res of responses) {
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('content-encoding'), wanted, encoding)
      assert.equal(res.headers.get('vary'), 'Accept-Encoding')
      const data = await res.json()
      assert.ok(data.catalog || data.timeline)
    }
  }
})
test('cancelling an active series releases the slot immediately and cannot leak a stale response', async (t) => {
  const pool = new Pool({ size: 1, timeout: 10000 })
  t.after(() => pool.close())
  const c = new AbortController()
  const first = pool.run('trials', { profile, seed: 42, iterations: 512 }, c.signal)
  const next = pool.run('simulate', { profile })
  c.abort()
  await assert.rejects(first, (e) => e.status === 499)
  const r = await next
  assert.ok(r.total > 0)
  assert.ok(r.timeline.length > 0)
  assert.equal(r.iterations, undefined)
})
test('panel endpoint follows simulation, with no need to run a battle in the editor', async () => {
  const response = await post('panel', { profile, slot: 1 })
  assert.equal(response.status, 200)
  const report = await (await post('simulate', { profile })).json()
  assert.deepEqual((await response.json()).panel, report.panels[1])
  assert.equal(
    (await post('panel', { profile: { ...profile, team: profile.team.slice(0, 1) }, slot: 2 })).status,
    400,
  )
})
test('trial and replay APIs and the CLI agree, including a specific sample index', async () => {
  const input = { profile, seed: 345678, iterations: 8 }
  const r = await post('trials', input)
  assert.equal(r.status, 200)
  const series = await r.json()
  const replay = { profile, seed: input.seed, index: series.maximum }
  const sample = await (await post('attempt', replay)).json()
  assert.equal(sample.total, Math.max(...series.totals))
  for (const [mode, body, expected] of [
    ['--trials', input, series],
    ['--attempt', replay, sample],
  ]) {
    const cli = spawnSync(process.execPath, ['server/cli.js', mode], {
      input: JSON.stringify(body),
      encoding: 'utf8',
    })
    assert.equal(cli.status, 0, cli.stderr)
    assert.deepEqual(JSON.parse(cli.stdout), expected)
  }
  assert.equal((await post('trials', { ...input, iterations: 1000000 })).status, 400)
  assert.equal((await post('attempt', { ...replay, index: -1 })).status, 400)
})
test('HTTP lineup requires an explicit mode and returns the same result as CLI', async () => {
  const request = { profile, slot: 0, variants: [presets[6].profile.team[0]] }
  assert.equal((await post('rank', request)).status, 400)
  const body = { ...request, mode: 'lineup' }
  const response = await post('rank', body)
  assert.equal(response.status, 200)
  const cli = spawnSync(process.execPath, ['server/cli.js', '--rank'], {
    input: JSON.stringify(body),
    encoding: 'utf8',
  })
  assert.equal(cli.status, 0, cli.stderr)
  assert.deepEqual(await response.json(), JSON.parse(cli.stdout))
  assert.equal((await post('rank', { ...request, mode: 'oops' })).status, 400)
})
test('fails closed on malformed requests and keeps serving health', async () => {
  for (const [path, obj, status, headers] of [
    ['simulate', '{', 400],
    ['simulate', { profile: {} }, 400],
    ['rank', { profile, slot: 4, variants: [] }, 400],
    ['simulate', { profile }, 403, { Origin: 'https://example.org' }],
    ['simulate', { profile }, 415, { 'Content-Type': 'text/plain' }],
    ['simulate', 'x'.repeat(1024 * 1024 + 1), 413],
    ['weights', { profile, slot: '0' }, 400],
    ['missing', {}, 404],
    ['simulate', { profile, unknown: true }, 400],
  ]) {
    const res = await post(path, obj, headers)
    assert.equal(res.status, status, path + ' expected ' + status)
    assert.equal(typeof (await res.json()).error, 'string')
  }
  assert.equal((await fetch(root + '/server/catalog.js')).status, 404)
  assert.equal((await fetch(root + '/api/health')).status, 200)
})
test('pool rejects overload, aborts pending tasks and replaces a timed-out worker', async (t) => {
  const pool = new Pool({ size: 1, maxPending: 1, timeout: 1 })
  t.after(() => pool.close())
  const first = pool.run('simulate', { profile })
  const c = new AbortController()
  const second = pool.run('simulate', { profile }, c.signal)
  await assert.rejects(pool.run('simulate', { profile }), (e) => e.status === 503)
  c.abort()
  await assert.rejects(second)
  await assert.rejects(first, (e) => e.status === 504)
  pool.timeout = 10000
  assert.ok((await pool.run('simulate', { profile })).total > 0)
})

test('Only two-wave profiles yield a compact clear summary with the same results as /simulate and CLI', async () => {
  const { catalog } = await import('../server/catalog.js')
  const { withNode } = await import('../shared/hall.js')
  const { totalHP } = await import('../shared/formation.js')
  assert.equal((await post('clear', { profile })).status, 400)
  for (const [index, key, cycles] of [
    [0, '7.1', 3],
    [5, '12.1', 1],
    [22, '12.2', 6],
  ]) {
    const p = withNode(presets[index].profile, catalog.stages, key)
    p.battle.cycles = cycles
    if (index === 5) p.team = p.team.map((m) => (m.charId === '1511' ? { ...m, eidolon: 6 } : m))
    const short = await post('clear', { profile: p })
    assert.equal(short.status, 200)
    const summary = await short.json()
    const full = await (await post('simulate', { profile: p })).json()
    for (const key of ['model', 'total', 'rotation', 'reachedAt', 'spentCycles', 'transition'])
      assert.deepEqual(summary[key], full[key], key)
    for (const key of ['defeats', 'effective', 'goal', 'entryLoss'])
      assert.equal(summary[key], full.reinforcements[key] ?? 0, key)
    assert.equal(summary.timeline, undefined)
    assert.equal(summary.hp, totalHP(p.enemy))
    assert.equal(
      summary.progress,
      summary.spentCycles == null ? (summary.effective + summary.entryLoss) / summary.hp : 1,
    )
    const cli = spawnSync(process.execPath, ['server/cli.js', '--clear'], {
      input: JSON.stringify(p),
      encoding: 'utf8',
    })
    assert.equal(cli.status, 0, cli.stderr)
    assert.deepEqual(JSON.parse(cli.stdout), summary)
  }
})

test('stat bases accept only validated cone choices and bounded batches', async () => {
  const input = { profile, slot: 0, cones: [null, profile.team[0].lightcone] }
  const response = await post('bases', input)
  assert.equal(response.status, 200)
  const { seeds, sets } = await response.json()
  assert.equal(seeds.length, 2)
  assert.ok(Object.keys(sets).length >= 60)
  for (const bad of [
    { slot: 4 },
    { cones: [] },
    { cones: Array(129).fill(null) },
    { cones: [{ id: '99999', superimposition: 1 }] },
    { cones: [{ id: '20000', superimposition: 1, level: 70 }] },
    { cones: [{ id: '20000', superimposition: 5, extra: true }] },
    { relics: [] },
  ]) {
    assert.equal((await post('bases', { ...input, ...bad })).status, 400)
  }
})
