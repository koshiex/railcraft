import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { openPanelConnection } from '../web/hoyo-connection.ts'
import { extensionId, panelName, waitForPanel } from '../shared/hoyolab/protocol.js'
import { card } from '../test-support/hoyolab.js'
import { hoyoSnapshot } from '../shared/hoyolab/snapshot.js'

function session(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const connections = []
  const runtime = {
    connect(id, { name }) {
      let emit, lose
      const port = {
        onMessage: { addListener: (f) => (emit = f) },
        onDisconnect: { addListener: (f) => (lose = f) },
        postMessage: mock.fn(),
        disconnect: mock.fn(),
      }
      connections.push({
        id,
        name,
        code: name.slice(panelName.length),
        port,
        emit: (msg) => emit(msg),
        lose: () => lose(),
      })
      return port
    },
  }
  const progress = mock.fn(),
    accept = mock.fn(),
    error = mock.fn()
  const abort = new AbortController()
  openPanelConnection(abort.signal, { progress, error, accept }, runtime)
  return { connections, progress, error, abort, accept }
}
const ready = (p) => p.emit({ type: 'ready', code: p.code })
const data = (p) => p.emit({ type: 'preview', code: p.code, snapshot: hoyoSnapshot(card()) })
test('only the paired panel can deliver one result, the webpage only sends an acknowledgement', (t) => {
  const { connections, progress, error, accept } = session(t)
  const p = connections[0]
  assert.equal(p.id, extensionId)
  assert.match(p.code, /^\d{6}$/)
  data(p)
  assert.equal(accept.mock.callCount(), 0)
  ready(p)
  assert.deepEqual(progress.mock.calls.at(-1).arguments, [{ code: p.code, ready: true }])
  p.emit({ type: 'preview', code: 'wrong', snapshot: hoyoSnapshot(card()) })
  assert.equal(accept.mock.callCount(), 0)
  data(p)
  data(p)
  assert.equal(accept.mock.callCount(), 1)
  assert.deepEqual(accept.mock.calls[0].arguments[0], hoyoSnapshot(card()))
  assert.deepEqual(
    p.port.postMessage.mock.calls.map((c) => c.arguments),
    [[{ type: 'accepted' }]],
  )
  t.mock.timers.tick(waitForPanel + 10)
  assert.equal(error.mock.callCount(), 0)
  assert.equal(connections.length, 1)
})
test('connection is retried when a player opens the panel late, closing the dialog cancels it', (t) => {
  const { connections, accept, abort, error } = session(t)
  const a = connections[0]
  a.lose()
  t.mock.timers.tick(2100)
  assert.equal(connections.length, 2)
  const b = connections[1]
  assert.equal(a.code, b.code)
  ready(a)
  data(a)
  ready(b)
  abort.abort()
  data(b)
  assert.equal(accept.mock.callCount(), 0)
  assert.equal(b.port.disconnect.mock.callCount(), 1)
  t.mock.timers.tick(waitForPanel + 10)
  assert.equal(connections.length, 2)
  assert.equal(error.mock.callCount(), 0)
})
test('expiry and malformed input close the invitation without hanging the importer', (t) => {
  const { connections, accept, error } = session(t)
  ready(connections[0])
  t.mock.timers.tick(waitForPanel + 1)
  data(connections[0])
  assert.equal(error.mock.callCount(), 1)
  assert.equal(accept.mock.callCount(), 0)
  assert.equal(connections[0].port.disconnect.mock.callCount(), 1)
})
test('failed validation is visible to the panel and does not echo the source', (t) => {
  const { error, connections, accept } = session(t)
  const p = connections[0]
  accept.mock.mockImplementation(() => {
    throw Error('private-input')
  })
  ready(p)
  data(p)
  assert.deepEqual(p.port.postMessage.mock.calls[0].arguments, [{ type: 'rejected' }])
  assert.doesNotMatch(error.mock.calls[0].arguments[0], /private-input/)
})

test('a closed panel during acknowledgement does not undo a completed preview or leave a retry pending', (t) => {
  const { connections, accept, error } = session(t)
  const p = connections[0]
  p.port.postMessage.mock.mockImplementation(() => {
    throw Error('port closed')
  })
  ready(p)
  data(p)
  assert.equal(accept.mock.callCount(), 1)
  t.mock.timers.tick(waitForPanel + 10)
  assert.equal(p.port.disconnect.mock.callCount(), 1)
  assert.equal(connections.length, 1)
  assert.equal(error.mock.callCount(), 0)
})
