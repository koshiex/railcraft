import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../test-support/battle.js'
import { advance, hookApi } from '../vendor/engine2/sim.js'
import { cleanse, freeControl, inflict } from '../vendor/engine2/enemy-effects.js'

function trapped() {
  const f = setup([1304])
  f.st.custom[1304].bet = 7
  f.st.custom[1304].threats = { freeze: { left: 1, raw: 50, level: 80 } }
  const api = hookApi(f.st, f.ctx, 0)
  const counters = () => f.logs().filter((e) => e.action === 'F')
  return { ...f, api, counters }
}

test('Aventurine discharges accumulated Blind Bet once when cleansed, only after the last control is gone', () => {
  const f = trapped()
  const { api, counters } = f
  api.custom.guardTurn = 3
  assert.equal(
    inflict(api, { strength: 1, effect: { kind: 'imprisonment', fixed: true, amount: 0 } }, true)[0].success,
    true,
  )
  assert.equal(cleanse(api), 'freeze')
  assert.equal(counters().length, 0)
  assert.equal(cleanse(api), 'imprisonment')
  assert.equal(counters().length, 1)
  assert.equal(api.custom.bet, 0)
  api.custom.bet = 7
  assert.equal(cleanse(api), undefined)
  freeControl(api)
  assert.equal(counters().length, 1)
})
test('a skipped frozen turn releases a charged follow-up before the next normal action', () => {
  const f = trapped()
  advance(f.st, f.ctx)
  assert.equal(f.counters().length, 1)
  assert.equal(f.counters()[0].av, 100)
  assert.equal(f.st.av, 150)
})
test('removing all control releases a single held attack even with two statuses', () => {
  const f = trapped()
  f.api.custom.threats.sleep = { left: 1 }
  freeControl(f.api)
  assert.equal(f.counters().length, 1)
})
