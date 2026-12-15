import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, buildResult, hookApi } from '../vendor/engine2/sim.js'
import { inflict } from '../vendor/engine2/enemy-effects.js'
import { pairOf } from '../vendor/engine2/aggro.js'

// A lone target receives the ten 5-energy bounces before the 10-energy
// immediate-action mark. Both hits must be accounted even in an auto cast.
function fight(id, ultMode = 'off', shield = 0) {
  const f = setup([id], {
    cycles: 1,
    enemy: { level: 80, attackId: 4044010, spd: 100, attacks: 'auto' },
    policy: [{ ultMode }],
    stats: [{ def: 1000, hp: 10000, effectRes: 0, spd: 20, energyRegen: 0 }],
  })
  f.st.enemy.attackTurn = 1
  if (shield) f.st.units[0].buffs.push({ key: 'shield', stat: 'shield', value: shield, stacks: 1 })
  const api = hookApi(f.st, f.ctx, 0)
  inflict(api, { id: 100501202, position: 0, strength: 100, effect: { kind: 'freeze', scale: 1 } }, true)
  advance(f.st, f.ctx)
  const events = logToArray(f.st.log)
  const hit = events.find((e) => e.enemyMove?.id === 404401003)
  return { ...f, api, events, hit, member: () => buildResult(f.st, f.ctx, []).byMember[0] }
}
test('Antinomy removes control and advances the hero. Unspent temporary energy expires at turn end', () => {
  const f = fight(1105)
  assert.equal(f.st.av, 100)
  assert.equal(f.st.pending.unit, 0)
  assert.equal(f.api.custom.threats.freeze, undefined)
  const receipt = f.hit.incoming[0]
  assert.equal(receipt.regeneration.credited, 10)
  assert.equal(receipt.antinomy.before, 60)
  assert.equal(receipt.antinomy.added, 30)
  assert.equal(receipt.energyAfter, 90)
  assert.equal(f.member().enemyEnergy.credited, 60)
  f.act('E')
  assert.equal(f.st.units[0].energy, 60)
  assert.equal(f.member().antinomy.expired, 1)
})
test('spending the immediate Ultimate pays half of maximum HP at the same AV, shield first, and disables rollback', () => {
  for (const shield of [0, 20000]) {
    const f = fight(1105, 'asap', shield)
    const ult = f.events.find((e) => e.action === 'Q')
    assert.equal(ult.av, 100)
    assert.equal(ult.antinomy.paid, shield ? 0 : 5000)
    assert.equal(ult.antinomy.absorbed, shield ? 5000 : 0)
    assert.equal(f.st.units[0].custom.antinomy, undefined)
    assert.equal(f.member().antinomy.used, 1)
    assert.equal(f.member().enemyEnergy.credited, 60)
    assert.ok(f.st.units[0].energy < 60)
  }
})
test('Acheron receives no hit energy but can use Antinomy, including matching Knot counters', () => {
  const f = fight(1308, 'asap')
  assert.equal(f.member().enemyEnergy.credited, 0)
  assert.equal(f.hit.incoming[0].antinomy.before, 5)
  assert.equal(f.hit.incoming[0].energyAfter, 9)
  assert.equal(f.events.filter((e) => e.action === 'Q').length, 1)
  assert.equal(
    f.api.custom.knots.reduce((a, b) => a + b, 0),
    f.api.custom.dreams,
  )
  close(f.api.custom.hpRatio, f.hit.incoming[0].hpAfter - 0.5)
})
test('Zandar’s pair excludes all spirits even with a complete party and independent spirit aggro', () => {
  const f = setup([1413, 8007], { enemy: { attackId: 4044010, attacks: 'auto' } })
  f.cast('skill', 1)
  for (let i = 0; i < 20; i++) assert.deepEqual(new Set(pairOf(f.st, f.ctx, 0, true)), new Set([0, 1]))
})
