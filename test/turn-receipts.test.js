import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../test-support/battle.js'
import { initialState, startBattle, logToArray, advance } from '../vendor/engine2/sim.js'
import { randomState, check } from '../vendor/engine2/random.js'

function receipt(details, series = true) {
  const { ctx } = setup([1105], {
    enemy: { spd: 160, incoming: { target: 'first', hpLoss: 0.05, energy: 5 } },
    options: { details },
  })
  ctx.members[0].hooks = Object.fromEntries(
    ['onBattleStart', 'onBattleReady', 'onEnemyTurn', 'onEnemyAttack'].map((kind) => [
      kind,
      (api) => check(api, kind, 0.5),
    ]),
  )
  const st = initialState(ctx)
  if (series) st.rng = randomState(36, 11)
  advance(startBattle(st, ctx), ctx)
  return { entries: logToArray(st.log), rng: st.rng }
}
test('checks attach to the right turn even when there is no ally action', () => {
  const { entries, rng } = receipt(true)
  assert.deepEqual(
    entries.map((e) => e.av),
    [0, 0, 62.5],
  )
  assert.deepEqual(
    entries.map((e) => e.checks?.map((c) => c.kind)),
    [['onBattleStart'], ['onBattleReady'], ['onEnemyTurn', 'onEnemyAttack']],
  )
  assert.equal(entries[2].incoming[0].hpAfter, 0.95)
  assert.equal(
    entries.every((e) => e.damage === 0),
    true,
  )
  const compact = receipt(false)
  assert.deepEqual(compact.rng, rng)
  assert.equal(compact.entries.length, 1)
  assert.equal(compact.entries[0].checks, undefined)
  assert.deepEqual(receipt(true, false).entries, compact.entries)
})

test('a listener receives one final debuff result after the last teammate regardless of team position', () => {
  for (const listener of [0, 1]) {
    const { ctx, cast } = setup([1105, 1101])
    const seen = []
    ctx.members[listener].hooks = {
      onDebuffsResolved: (api) =>
        seen.push([api.actor, api.debuffApplied, api.isAttack, api.state.debuffOwners]),
    }
    ctx.members[1 - listener].hooks = { onAnyAction: (api) => api.markDebuff() }
    cast('basic')
    assert.deepEqual(seen, [[0, true, true, 1 << (1 - listener)]])
  }
})
