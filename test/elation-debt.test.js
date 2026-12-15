import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, hookApi, buildResult, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { hpFraction } from '../vendor/engine2/overrides/_erudition.js'
import { addBreakStatus } from '../vendor/engine2/break-status.js'
import { triggerEcho } from '../vendor/engine2/turbulence.js'
import { creditDefeats } from '../vendor/engine2/reinforcements.js'

function team(eidolon = 6, enemy = {}, atk = 1000, allies = [1105, 1511]) {
  return setup(allies, {
    gear: [{}, { eidolon }],
    stats: [{ atk }, {}, { atk: 100 }],
    enemy: { maxHp: 1000, elite: true, defeatAll: true, ...enemy },
  })
}
const report = ({ ctx, st }) => buildResult(st, ctx, [])
const main = (b) => report(b).byTarget[0]
for (const [e, hits, initial, occupied, overkill] of [
  [0, 3, 0, 250, 350],
  [5, 3, 0, 250, 350],
  [6, 2, 200, 400, 100],
]) {
  test('Aha E' + e + ' credits only real HP loss, excludes occupied HP and overkill', () => {
    const b = team(e)
    assert.deepEqual(main(b).debt, { occupied: initial, entryLoss: initial })
    assert.equal(b.st.dmg, 0)
    assert.equal(b.st.shared.defeats, undefined)
    const old = cloneState(b.st)
    for (let i = 0; i < hits; i++) {
      assert.equal(b.st.reachedAt, undefined)
      b.cast('basic')
      assert.equal(b.st.dmg, 450 * (i + 1))
    }
    const target = main(b)
    assert.deepEqual(target.debt, { occupied, entryLoss: initial })
    assert.equal(target.hpLeft, 0)
    assert.equal(target.effective, 1000 - initial)
    assert.equal(target.overkill, overkill)
    assert.equal(b.st.shared.hpDamage, 1000 - initial)
    assert.equal(report(b).reinforcements.entryLoss ?? 0, initial)
    assert.equal(report(b).timeline.find((t) => t.defeat).defeat.overkill, overkill)
    assert.equal(main({ ...b, st: old }).hpLeft, 1000 - initial)
  })
}
test('Aha E6 changes the 50% threshold against original Max HP for Herta', () => {
  for (const e of [0, 6]) {
    const b = team(e, {}, 700, [1105, 1511, 1013])
    b.cast('basic')
    assert.equal(
      b.logs().some((t) => t.charId === '1013'),
      e === 6,
    )
    close(hpFraction(hookApi(b.st, b.ctx, 0)), (e === 6 ? 0.8 : 1) - b.st.dmg / 1000)
  }
})
test('Elation debt does not shrink Max HP scalars, charging on DoT but not Echo of Darkness', () => {
  const b = team(6, { maxHp: 10000, toughness: 300, turbulence: 'echo' }, 1000, [1111, 1511])
  const { st, ctx } = b
  addBreakStatus(hookApi(st, ctx, 0), 0)
  close(st.enemy.dots[0].hit.base, 700)
  st.enemy.dots = []
  b.cast('skill')
  const prev = main(b)
  close(prev.debt.occupied, 2000 + st.dmg / 4)
  st.echo.charge = 1
  const event = triggerEcho(st, ctx, creditDefeats)
  close(event.damage, 200)
  close(main(b).hpLeft, prev.hpLeft - 200)
  assert.deepEqual(main(b).debt, prev.debt)
  st.timers = []
  for (const u of st.units) u.nextAv = 600
  st.enemy.nextAv = 110
  advance(st, ctx)
  const dot = logToArray(st.log).find((t) => t.action === 'DoT')
  close(dot.damage, 1080)
  close(main(b).debt.occupied, 2000 + (st.dmg - 200) / 4)
})
test('A replacement starts its own debt. Duplicate slots and promoted neighbours keep independent values', () => {
  const b = team(6, { count: 2, defeatAll: false, reinforcements: { goal: 5, energy: 10 } })
  for (let i = 1; i <= 2; i++) {
    b.cast('basic')
    b.cast('basic')
    const r = report(b)
    assert.equal(r.byTarget[0].effective, i * 800)
    assert.equal(r.byTarget[0].hpLeft, 800)
    assert.deepEqual(r.byTarget[0].debt, { occupied: 200, entryLoss: 200 * (i + 1) })
    assert.deepEqual(r.byTarget[1].debt, { occupied: 200, entryLoss: 200 })
    assert.equal(r.reinforcements.entryLoss, 200 * (i + 2))
  }
  const v = team(6, { count: 2 })
  v.cast('basic')
  v.cast('basic')
  v.cast('basic')
  assert.deepEqual(
    report(v).byTarget.map((t) => [t.hpLeft, t.debt.occupied]),
    [
      [0, 400],
      [350, 312.5],
    ],
  )
})
test('A training dummy does not disappear. No HP assumed for an unspecified target', () => {
  const b = team(6, { defeatAll: false })
  for (let i = 0; i < 3; i++) b.cast('basic')
  assert.equal(main(b).damage, 1350)
  assert.equal(main(b).hpLeft, 0)
  assert.equal(main(b).debt.occupied, 400)
  assert.equal(b.st.shared.hpDamage, undefined)
  assert.equal(report(b).reinforcements, undefined)
  const v = team(6, { defeatAll: false, maxHp: undefined })
  v.cast('basic')
  assert.equal(main(v).debt, undefined)
  assert.equal(main(v).hpLeft, undefined)
})
