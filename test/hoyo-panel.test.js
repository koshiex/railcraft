import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { card, records } from '../test-support/hoyolab.js'
import {
  chronicleURL,
  extensionId,
  panelName,
  isChronicle,
  appOrigin,
  playerCode,
} from '../shared/hoyolab/protocol.js'
import { receiveCards } from '../shared/hoyolab/receive.js'

const full = 'https://sg-act-public-api.hoyolab.com/event/game_record/hkrpg/api/avatar/info'
const web = 'http://127.0.0.1:4317'
const from = (url) => ({ frameId: 0, url, origin: new URL(url).origin, tab: { id: 100 } })
test('extension install id is stable and permissions are limited to the game record and loopback origin', () => {
  const x = JSON.parse(readFileSync(new URL('../shared/hoyolab/manifest.json', import.meta.url)))
  const hash = createHash('sha256').update(Buffer.from(x.key, 'base64')).digest('hex').slice(0, 32)
  assert.equal([...hash].map((x) => String.fromCharCode(97 + parseInt(x, 16))).join(''), extensionId)
  assert.equal(x.manifest_version, 3)
  assert.ok(x.devtools_page)
  assert.deepEqual(x.host_permissions, ['https://act.hoyolab.com/*'])
  assert.deepEqual(x.externally_connectable.matches.sort(), ['http://127.0.0.1/*', 'http://localhost/*'])
  for (const name of ['permissions', 'content_scripts', 'background', 'web_accessible_resources'])
    assert.ok(!x[name])
  assert.match(x.content_security_policy.extension_pages, /connect-src 'none'/)
})
test('HoYoLAB and the recipient are checked independently. An iframe or a non-local tab cannot receive a card', () => {
  assert.equal(isChronicle(chronicleURL), true)
  assert.equal(
    isChronicle('https://act.hoyolab.com/app/community-game-records-sea/rpg/index.html?gid=6#/hsr'),
    true,
  )
  for (const url of [
    null,
    '',
    'https://act.hoyolab.com/',
    chronicleURL.replace('/rpg/', '/zzz/'),
    chronicleURL.replace('.com/', '.com.example/'),
    'https://account.hoyoverse.com/',
  ])
    assert.equal(isChronicle(url), false)
  assert.equal(appOrigin(from(web + '/')), web)
  assert.equal(appOrigin(from('http://localhost:5757/index.html')), 'http://localhost:5757')
  for (const bad of [
    from(web + '/app'),
    from('https://127.0.0.1/'),
    from('http://localhost.example/'),
    from('http://[::1]/'),
    from('http://192.168.0.20/'),
    { ...from(web), frameId: 2 },
    { ...from(web), origin: 'null' },
    { ...from(web), id: extensionId },
    {},
  ])
    assert.equal(appOrigin(bad), null)
  assert.equal(playerCode(panelName + '001234'), '001234')
  for (const str of [null, '', panelName, panelName + 'abc', panelName + '1234567', panelName + '0123-5'])
    assert.equal(playerCode(str), null)
})

function controlled() {
  let listener
  const update = mock.fn()
  const devtools = {
    network: {
      onRequestFinished: {
        addListener(callback) {
          assert.equal(listener, undefined)
          listener = callback
        },
        removeListener(callback) {
          assert.equal(listener, callback)
          listener = undefined
        },
      },
    },
    inspectedWindow: { reload: mock.fn() },
  }
  const emit = (url, value, encoding, method = 'GET') => {
    const getContent = mock.fn((cb) => {
      if (value != null) cb(value, encoding)
    })
    const entry = {
      getContent,
      request: {
        url,
        method,
        get headers() {
          throw Error('unexpected headers')
        },
      },
      get response() {
        throw Error('unexpected response')
      },
    }
    listener?.(entry)
    return getContent
  }
  const start = (notify) => receiveCards(devtools, update, notify)
  return { start, update, emit, listening: () => Boolean(listener), reload: devtools.inspectedWindow.reload }
}

test('one explicit refresh reads only the specific character response and removes the listener immediately', () => {
  const c = controlled()
  assert.equal(c.listening(), false)
  const stop = c.start()
  assert.equal(c.reload.mock.callCount(), 1)
  for (const url of [
    null,
    '',
    'https://sg-act-public-api.hoyolab.com',
    full + '/other',
    full.replace('.com/', '.com.example/'),
    full.replace('/hkrpg/', '/genshin/'),
    full.replace('https:', 'http:'),
    'https://example.org/?next=' + full,
    full.replace('/avatar/info', '/user/info'),
  ]) {
    assert.equal(c.emit(url, '').mock.callCount(), 0)
  }
  assert.equal(c.update.mock.callCount(), 0)
  c.emit(full + '?lang=ru-ru', JSON.stringify(records(card())))
  assert.equal(c.listening(), false)
  assert.equal(c.update.mock.callCount(), 1)
  const [result] = c.update.mock.calls[0].arguments
  assert.equal(result.snapshot.avatar_list.length, 1)
  assert.doesNotMatch(JSON.stringify(result), /test-private|985761234/)
  assert.equal(c.emit(full, '').mock.callCount(), 0)
  stop()
})

test('a cancelled read drops late callbacks even when the next tab opened, including batched updates', () => {
  const c = controlled()
  const stop = c.start()
  const a = c.emit(full)
  const b = c.emit(full)
  stop()
  c.start()
  a.mock.calls[0].arguments[0](JSON.stringify(records(card())))
  assert.equal(c.update.mock.callCount(), 0)
  c.emit(
    'https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/avatar/info',
    Buffer.from(JSON.stringify(records(card(1308)))).toString('base64'),
    'base64',
  )
  b.mock.calls[0].arguments[0](JSON.stringify(records(card())))
  assert.equal(c.update.mock.callCount(), 1)
  assert.equal(c.update.mock.calls[0].arguments[0].snapshot.avatar_list[0].id, 1308)
  assert.ok(!c.listening())
})

test('no raw text leaks through errors, invalid cards and expiry release listeners', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const raw of [
    'test-private',
    JSON.stringify({ ...records(card()), retcode: -100 }),
    JSON.stringify({ log: { entries: [] } }),
    ' '.repeat(20 * 1024 ** 2 + 1),
  ]) {
    const c = controlled()
    c.start()
    c.emit(full, raw)
    assert.equal(c.listening(), false)
    assert.equal(c.update.mock.callCount(), 1)
    const result = c.update.mock.calls[0].arguments[0]
    assert.ok(result.error && !result.snapshot)
    assert.doesNotMatch(result.error, /test-private|985761234/)
  }
  const c = controlled()
  c.start()
  t.mock.timers.tick(120000)
  assert.equal(c.listening(), false)
  assert.match(c.update.mock.calls[0].arguments[0].error, /время|не поступили/i)
})

test('the shared HoYoLAB game record link is accepted only when it selects Star Rail', () => {
  const page = 'https://act.hoyolab.com/app/community-game-records-sea/index.html'
  assert.ok(isChronicle(page + '?bbs_auth_required=true&gid=6&v=103'))
  for (const url of [
    page,
    page + '?gid=2',
    page + '?wrongid=6',
    page + '?gid=2&gid=6',
    page + '?gid=6#zzz&gid=2',
    page + '#gid=6',
    page + '?gid=60',
    page + '?guid=6',
    page + '/other?gid=6',
  ])
    assert.equal(isChronicle(url), false, url)
})
test('preflight never consumes a read. A summary can be followed by the detailed roster in the same refresh', () => {
  const c = controlled()
  const status = mock.fn()
  c.start(status)
  assert.equal(c.emit(full, '', '', 'OPTIONS').mock.callCount(), 0)
  assert.equal(c.emit(full, '', '', 'HEAD').mock.callCount(), 0)
  const partial = card(1101)
  partial.skills = []
  for (const r of [...partial.relics, ...partial.ornaments]) {
    r.main_property = null
    r.properties = []
  }
  const empty = { ...card(1001), ornaments: [], relics: [] }
  c.emit(full, JSON.stringify(records(partial, empty)))
  assert.equal(status.mock.callCount(), 1)
  assert.equal(c.update.mock.callCount(), 0)
  assert.equal(c.listening(), true)
  c.emit(full, JSON.stringify(records(card(), card(1001))), '', 'POST')
  assert.equal(c.update.mock.callCount(), 1)
  assert.deepEqual(
    c.update.mock.calls[0].arguments[0].snapshot.avatar_list.map((m) => m.id),
    [1102, 1001],
  )
  assert.equal(c.listening(), false)
})
test('a summary expires with an actionable message and cannot become a silent gear wipe', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const c = controlled()
  c.start()
  c.emit(
    full,
    JSON.stringify(records({ id: 1102, rank: 1, level: 80, skills: [], ornaments: [], relics: [] })),
  )
  t.mock.timers.tick(90001)
  const event = c.update.mock.calls[0].arguments[0]
  assert.match(event.error, /сводк|подробн/i)
  assert.ok(!event.snapshot)
  assert.equal(c.listening(), false)
})

test('a character directory without any equipment fields waits for full cards, but an account error is terminal', () => {
  const overview = records({ id: 1204, level: 80, rank: 0, name: 'test-private' })
  for (const result of [records(card(1204)), { ...overview, retcode: -100 }]) {
    const wait = mock.fn()
    const c = controlled()
    c.start(wait)
    c.emit(full, JSON.stringify(overview))
    assert.equal(wait.mock.callCount(), 1)
    assert.equal(c.update.mock.callCount(), 0)
    assert.doesNotMatch(JSON.stringify(wait.mock.calls[0].arguments), /test-private/)
    c.emit(full, JSON.stringify(result))
    assert.equal(c.listening(), false)
    assert.equal(c.update.mock.callCount(), 1)
    const event = c.update.mock.calls[0].arguments[0]
    if (result.retcode === 0) assert.equal(event.snapshot.avatar_list[0].id, 1204)
    else assert.match(event.error, /вход/)
  }
})
