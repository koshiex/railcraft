import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { recipientDebuffs } from '../vendor/engine2/equipment.js'

// MoC 4.1.2, 3003010 (regular variant) is the side target. No event TV,
// Simulated Universe or challenge-specific modifications to Stove Heating.
function fixture() {
  const stage = catalog.stages.find((s) => s.key === '4.1.2')
  const enemy = configuration(withWave(presets[0].profile, stage, 0, false, true)).enemy
  const { st, ctx } = setup([1105], {
    enemy,
    stats: [{ hp: 40000, def: 950, spd: 100, effectRes: 0, energyRegen: 0 }],
    options: { details: true },
  })
  function strike(n = 1, multi = 1, position = 1) {
    const h = { dmgType: 'basic', scaling: 'atk', mult: 0.1, target: 'single', position }
    const basic = { ...ctx.members[0].skills.basic, hits: Array(multi).fill(h), toughness: {}, spCost: 0 }
    for (let i = 0; i < n; i++) castSkill(st, ctx, 0, basic, 'A', { noSP: true, noEnergy: true })
  }
  function until(t, state = st) {
    state.pending = null
    state.units[0].nextAv = t
    advance(state, ctx)
    return logToArray(state.log).filter((e) => e.enemyMove?.attackId === 3003010)
  }
  function dot() {
    st.enemy.dots.push({
      name: 'Natural tick',
      owner: 0,
      remaining: 1,
      position: 1,
      hit: {
        dmgType: 'dot',
        scaling: 'atk',
        mult: 0.1,
        element: 'Wind',
        position: 1,
        target: 'single',
      },
    })
  }
  return { st, ctx, until, strike, dot, oven: st.enemy.sides[0] }
}

test('the sixth attack resets the gauge from its insertion, not the original enemy action', () => {
  const f = fixture()
  f.until(40)
  f.strike(5, 3)
  f.strike(1, 1, 0)
  assert.equal(f.until(41).length, 0)
  f.strike()
  const branch = cloneState(f.st)
  const actions = f.until(140)
  assert.deepEqual(f.until(140, branch), actions)
  assert.deepEqual(
    actions.map((e) => [e.av, e.enemyMove.id]),
    [
      [41, 300301003],
      [131.91, 300301004],
    ],
  )
  assert.equal(actions[0].incoming, undefined)
  const [hit] = actions[1].incoming
  close(hit.damage.raw, actions[1].enemyMove.strength * 6.2)
  assert.equal(hit.regeneration.base, 20)
  const slow = hit.effects.find((e) => e.kind === 'slow')
  assert.equal(slow.amount, 0.2)
  assert.equal(slow.turns, 2)
  close(slow.chance, 0.5 * 1.2)
  assert.equal(f.oven.selfLoss, undefined)
})

test('6+6 overheats the oven, damages its own side only, then permanently lowers its DEF', () => {
  const f = fixture()
  f.until(40)
  f.strike(6)
  f.until(45)
  f.strike(6)
  const energy = f.st.units[0].energy
  const actions = f.until(50)
  assert.deepEqual(
    actions.map((e) => e.enemyMove.id),
    [300301003, 300301005],
  )
  assert.equal(actions[1].incoming, undefined)
  assert.equal(f.st.units[0].energy, energy)
  close(f.oven.selfLoss, 221972 * 0.3)
  close(f.st.enemy.selfLoss, 221972 * 0.05)
  const loss = actions[1].oven.loss
  assert.deepEqual(
    loss.map((x) => x.position),
    [0, 1],
  )
  close(loss[0].amount, 221972 * 0.05)
  close(loss[1].amount, 221972 * 0.3)
  const later = f.until(150)
  assert.deepEqual(
    later.slice(2).map((e) => [e.av, e.enemyMove.id]),
    [
      [130.91, 300301001],
      [130.91, 300301002],
    ],
  )
  const defense = (p) => recipientDebuffs(f.st, p).find((b) => b.stat === 'defShred')
  assert.equal(defense(0), undefined)
  assert.equal(defense(1).value, 0.5)
  close(buildResult(f.st, f.ctx).byTarget[1].selfLoss, 221972 * 0.3)
})

test('a sixth DoT on the oven turn replaces the normal pair and a second sixth DoT cancels the discharge', () => {
  const f = fixture()
  f.strike(5)
  f.dot()
  const first = f.until(100)
  assert.deepEqual(
    first.map((e) => [e.av, e.enemyMove.id]),
    [[90.91, 300301003]],
  )
  f.strike(5)
  f.dot()
  const actions = f.until(190)
  assert.deepEqual(
    actions.map((e) => [e.av, e.enemyMove.id]),
    [
      [90.91, 300301003],
      [181.82, 300301005],
    ],
  )
  close(f.oven.selfLoss, 221972 * 0.3)
})

test('the final enemy HP paid is capped, never credited as an allied attack or an allied kill', () => {
  const f = fixture()
  f.strike(6)
  f.until(5)
  f.strike(6)
  f.oven.selfLoss = 221972 - f.oven.damage - 3000
  f.st.enemy.selfLoss = 147981 - 4000
  f.until(10)
  const events = logToArray(f.st.log)
  const gone = events.filter((e) => e.defeat)
  assert.equal(gone.length, 2)
  assert.ok(gone.every((e) => e.charId == null && e.defeat.energy === 0 && e.defeat.code === 'oven'))
  assert.deepEqual(
    events.find((e) => e.oven?.stage === 'explosion').oven.loss.map((x) => Math.round(x.amount)),
    [4000, 3000],
  )
})
