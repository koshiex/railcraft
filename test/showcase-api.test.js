import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server/app.js'
import { avatar, output } from '../test-support/showcase.js'

const uid = '123456789'
const payload = () => ({
  ...output(avatar()),
  ttl: 60,
  uid,
  token: 'DEMO_NOT_SHARED',
  owner: { nickname: 'DEMO_NOT_SHARED' },
})
async function endpoint(t, fetchImpl, options = {}) {
  const server = createApp({ showcase: { fetchImpl, enabled: true, ...options } })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return (body = { uid }, headers = {}) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/showcase', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...headers },
    })
}

test('only requests the public HSR route with a custom agent, strips account data and honors server TTL', async (t) => {
  let count = 0,
    clock = 1
  const post = await endpoint(
    t,
    async (url, init) => {
      count++
      assert.equal(url, 'https://enka.network/api/hsr/uid/' + uid)
      assert.equal(init.redirect, 'error')
      assert.match(init.headers['User-Agent'], /Railcraft/)
      return Response.json(payload())
    },
    { now: () => clock },
  )
  const r = await post()
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('cache-control'), 'no-store')
  const data = await r.json()
  assert.equal(data.inventory.characters.length, 1)
  assert.equal(data.inventory.items.length, 6)
  assert.ok(!JSON.stringify(data).includes(uid))
  assert.ok(!JSON.stringify(data).includes('DEMO_NOT_SHARED'))
  clock += 59000
  assert.equal((await post()).status, 200)
  assert.equal(count, 1)
  clock += 1000
  assert.equal((await post()).status, 200)
  assert.equal(count, 2)
})
test('coalesces identical pending lookups and limits other concurrent requests', async (t) => {
  let count = 0
  let release, started
  const ready = new Promise((r) => (started = r))
  const wait = new Promise((r) => (release = r))
  const post = await endpoint(t, async () => {
    count++
    started()
    await wait
    return Response.json(payload())
  })
  const first = post(),
    second = post()
  try {
    await ready
    const other = post({ uid: '223456789' })
    assert.equal((await other).status, 429)
    release()
    assert.equal((await first).status, 200)
    assert.equal((await second).status, 200)
    assert.equal(count, 1)
  } finally {
    release()
  }
})
test('rejects malformed, cross-site and offline requests before network access', async (t) => {
  let calls = 0
  const stub = () => {
    calls++
    return Response.json(payload())
  }
  const post = await endpoint(t, stub)
  for (const body of [
    { uid: 123456789 },
    { uid: '12345678' },
    { uid: '123456789/..' },
    { uid, host: 'example.org' },
    { uid: '000000000' },
  ]) {
    assert.equal((await post(body)).status, 400)
  }
  assert.equal((await post({ uid }, { Origin: 'https://example.org' })).status, 403)
  const offline = await endpoint(t, stub, { enabled: false })
  assert.equal((await offline()).status, 403)
  assert.equal(calls, 0)
})
for (const [name, fetcher, status] of [
  ['unknown profile', () => new Response(uid, { status: 404 }), 404],
  ['busy', () => new Response(uid, { status: 429 }), 429],
  ['maintenance', () => new Response(uid, { status: 424 }), 503],
  ['bad payload', () => Response.json({ uid }), 502],
  ['oversize payload', () => new Response('x'.repeat(2 * 1024 * 1024 + 1)), 502],
  [
    'network',
    () => {
      throw new TypeError(uid)
    },
    502,
  ],
  [
    'timeout',
    () => {
      throw new DOMException(uid, 'TimeoutError')
    },
    504,
  ],
])
  test('upstream error is clear and private / ' + name, async (t) => {
    const post = await endpoint(t, fetcher)
    const r = await post()
    assert.equal(r.status, status)
    const data = await r.json()
    assert.ok(data.error && !data.error.includes(uid))
  })
