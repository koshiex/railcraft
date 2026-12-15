import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, castSkill, hookApi } from '../vendor/engine2/sim.js'
import { party, restore } from '../vendor/engine2/health.js'
import { catalog, presets } from '../server/catalog.js'
import { run, clearNode } from '../server/model.js'
import { withNode } from '../shared/hall.js'
import { trials, attempt } from '../server/trials.js'
import { inspectReport } from '../tools/inspect-report.mjs'
const attack = 610.105752
function fixture(ids = [1105], enemy = {}) {
  return setup(ids, {
    stats: ids.map((_, i) => ({
      hp: 10000,
      def: i === 2 ? 2200 : 1100,
      spd: 20,
      energyRegen: i === 1 ? 0.2 : 0,
      outgoingHeal: 0,
    })),
    options: { details: true },
    enemy: {
      behavior: 'sam',
      scriptAttack: attack,
      level: 90,
      spd: 158.4,
      toughness: 600,
      maxHp: 1752061,
      defeatAll: true,
      allowBreak: true,
      ...enemy,
    },
  })
}
function until(f, at) {
  f.st.units[0].nextAv = at
  advance(f.st, f.ctx)
  return logToArray(f.st.log).filter((e) => e.incoming)
}
function spend(f, cost, attacking = true) {
  const hits = attacking
    ? [{ target: 'single', element: 'Thunder', dmgType: 'skill', scaling: 'atk', mult: 1 }]
    : []
  return castSkill(
    f.st,
    f.ctx,
    0,
    {
      ...f.ctx.members[0].skills.basic,
      hits,
      toughness: {},
      slot: 'enhancedBasic',
      spCost: cost,
      spGain: 0,
      energyGain: 0,
    },
    'E',
  )
}
test('a 40/60 blast credits each recipient once and evaluates their own DEF and ERR', () => {
  const f = fixture([1105, 1002, 1202, 1102])
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 1, order: 1, stacks: 1, value: 1 })
  const [e] = until(f, 90)
  assert.deepEqual(
    e.incoming.map((h) => h.charId),
    ['1002', '1105', '1202'],
  )
  assert.equal(e.targeting.reason, 'taunt')
  for (const [j, dmg] of [(attack * 2.2) / 2, (attack * 1.6) / 2, (attack * 1.6) / 3].entries()) {
    const h = e.incoming[j]
    close((h.hpBefore - h.hpAfter) * 10000, dmg)
    close(h.energyAfter - h.energyBefore, j === 0 ? 12 : 10)
  }
  assert.ok((f.st.custom[1102].hpRatio ?? 1) === 1)
})
test('successive attacks retain one turn clock and pay HP separately', () => {
  const f = fixture()
  const events = until(f, 218)
  assert.deepEqual(
    events.map((e) => e.sam.skills),
    [[2], [4, 2], [1], [5], [3], [2]],
  )
  assert.deepEqual(
    events.map((e) => e.incoming[0].energyAfter - e.incoming[0].energyBefore),
    [10, 10, 10, 20, 15, 10],
  )
  assert.equal(f.st.enemy.turns, 4)
  for (const [n, scale] of [2.2, 2.4, 2, 2.7, 1.8, 2.4].entries()) {
    const h = events[n].incoming[0]
    close((h.hpBefore - h.hpAfter) * 10000, (attack * scale) / 2)
    close(events[n].sam.selfLoss, [0, 0.04, 0.05, 0.06, 0.07, 0.08][n] * 1752061)
  }
})
test('a lethal counter cancels the second hit and its self-payment', () => {
  const f = fixture([1107], { maxHp: 10 })
  f.st.enemy.samStep = 2
  f.st.enemy.samEnergy = 5
  const events = until(f, 100)
  assert.equal(events.length, 1)
  assert.deepEqual(events[0].sam.skills, [1])
  close(events[0].sam.selfLoss, 0.1)
  assert.ok(f.st.reachedAt)
  assert.equal(logToArray(f.st.log).at(-1).action, 'defeat')
})
test('burning skill points charge nonlethal fire once. Nonattacking skills do not lower Molten Energy', () => {
  for (const [n, attacking] of [
    [1, true],
    [3, true],
    [1, false],
  ]) {
    const f = fixture()
    until(f, 145)
    const before = f.st.custom[1105].hpRatio
    const e = spend(f, n, attacking)
    close(e.sam.cost, (attack * 1.6) / 2)
    close((before - f.st.custom[1105].hpRatio) * 10000, (attack * 1.6) / 2)
    assert.equal(e.sam.energy, attacking ? 5 - n : 5)
    assert.equal(e.incoming, undefined)
    f.st.custom[1105].hpRatio = 0.0002
    close(spend(f, 1).sam.cost, 1)
    close(f.st.custom[1105].hpRatio, 0.0001)
  }
})
test('burning reduces incoming healing by 90 percentage points only for a different source', () => {
  const f = fixture([1102, 1002])
  const api = hookApi(f.st, f.ctx, 0)
  const heal = (i) => {
    const t = party(api)[i]
    t.pool.hpRatio = 0.5
    restore(api, t, 1000)
    return (t.pool.hpRatio - 0.5) * t.max
  }
  f.st.enemy.samEnergy = 5
  close(heal(0), 1000)
  close(heal(1), 100)
  f.st.custom[1002].incomingBonus = 0.2
  close(heal(1), 300)
  f.st.enemy.samEnergy = 0
  close(heal(1), 1200)
})
test('a manual incoming scenario replaces the scripted attacks, fixed toughness opts out', () => {
  const f = fixture([1105], { incoming: { target: 'first', hpLoss: 0.1, energy: 4 } })
  const events = until(f, 190)
  assert.equal(events.length, 3)
  close(f.st.custom[1105].hpRatio, 0.7)
  close(f.st.units[0].energy, 12)
  assert.equal(until(fixture([1105], { allowBreak: false }), 190).length, 0)
})
test('stage and replay keep incoming energy and aggro deterministic', () => {
  const p = withNode(presets[0].profile, catalog.stages, '10.2')
  assert.equal(p.enemy.nextWave.foes[0].scriptAttack, attack)
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.battle.cycles = 2
  p.options.beamWidth = 3
  const r = run(p)
  inspectReport(r, p)
  assert.equal(r.total, clearNode(p).total)
  const events = r.timeline.filter((e) => e.incoming)
  assert.ok(events.length > 1)
  assert.ok(events.every((e) => e.wave === 2))
  const input = { profile: p, seed: 817 }
  const s = trials({ ...input, iterations: 3 })
  for (let index = 0; index < 3; index++) {
    const replay = attempt({ ...input, index })
    inspectReport(replay, p)
    assert.equal(replay.total, s.totals[index])
    assert.ok(replay.timeline.some((e) => e.targeting?.reason === 'draw' || e.targeting?.reason === 'taunt'))
  }
})
