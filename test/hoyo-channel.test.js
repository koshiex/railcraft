import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { panelName } from '../shared/hoyolab/protocol.js'
import { recipients } from '../shared/hoyolab/recipients.js'
import { hoyoSnapshot } from '../shared/hoyolab/snapshot.js'
import { card } from '../test-support/hoyolab.js'

function signal() {
  const listeners = new Set()
  return {
    addListener: (f) => listeners.add(f),
    removeListener: (f) => listeners.delete(f),
    fire: (x) => {
      for (const f of listeners) f(x)
    },
  }
}
function invite(code = '905416', origin = 'http://127.0.0.1:4317') {
  return {
    name: panelName + code,
    sender: { tab: { id: 20 }, url: origin + '/', origin, frameId: 0 },
    onMessage: signal(),
    onDisconnect: signal(),
    postMessage: mock.fn(),
    disconnect: mock.fn(),
  }
}
const captured = hoyoSnapshot(card())
test('local recipients see only the readiness handshake until the user selects exactly one tab', () => {
  const done = mock.fn(),
    change = mock.fn()
  const list = recipients(change, done)
  const bad = invite('110022', 'https://example.org')
  list.connect(bad)
  assert.equal(list.tabs().length, 0)
  assert.equal(bad.disconnect.mock.callCount(), 1)
  const first = invite(),
    second = invite('954320')
  list.connect(first)
  list.connect(second)
  assert.equal(list.tabs().length, 2)
  for (const port of [first, second]) {
    assert.equal(port.postMessage.mock.callCount(), 1)
    assert.equal(port.postMessage.mock.calls[0].arguments[0].type, 'ready')
    assert.ok(!JSON.stringify(port.postMessage.mock.calls[0].arguments[0]).includes('avatar'))
    port.onMessage.fire({ type: 'accepted' })
  }
  assert.equal(done.mock.callCount(), 0)
  list.send(
    list.tabs().find((x) => x.code === '954320'),
    captured,
  )
  assert.equal(first.postMessage.mock.callCount(), 1)
  assert.equal(second.postMessage.mock.callCount(), 2)
  assert.deepEqual(second.postMessage.mock.calls.at(-1).arguments[0].snapshot, captured)
  second.onMessage.fire({ type: 'accepted' })
  assert.equal(done.mock.callCount(), 1)
  assert.equal(done.mock.calls[0].arguments[0], true)
  assert.deepEqual(list.tabs(), [])
})

test('close, expired links, and a lost tab never replay snapshots to another recipient', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const done = mock.fn()
  const list = recipients(mock.fn(), done)
  const a = invite(),
    b = invite('123456')
  list.connect(a)
  const old = list.tabs()[0]
  a.onDisconnect.fire()
  list.connect(b)
  list.send(old, captured)
  assert.equal(a.postMessage.mock.callCount(), 1)
  assert.equal(b.postMessage.mock.callCount(), 1)
  t.mock.timers.tick(240000)
  assert.equal(list.tabs().length, 0)
  const next = invite()
  list.connect(next)
  list.send(list.tabs()[0], captured)
  next.onDisconnect.fire()
  assert.equal(done.mock.calls[0].arguments[0], false)
  list.clear()
  next.onMessage.fire({ type: 'accepted' })
  assert.equal(done.mock.callCount(), 1)
})
test('failure to acknowledge does not report an import or resend automatically', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const done = mock.fn()
  const list = recipients(mock.fn(), done)
  const a = invite()
  list.connect(a)
  list.send(list.tabs()[0], captured)
  t.mock.timers.tick(15000)
  assert.equal(done.mock.callCount(), 1)
  assert.equal(done.mock.calls[0].arguments[0], false)
  assert.equal(a.postMessage.mock.callCount(), 2)
  assert.ok(a.disconnect.mock.callCount() > 0)
})
