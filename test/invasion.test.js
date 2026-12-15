import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { run, clearNode, rank } from '../server/model.js'
import { withNode, withWave } from '../shared/hall.js'
import { totalHP } from '../shared/formation.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'

const node = (key) => withNode(structuredClone(presets[0].profile), catalog.stages, key)
const wave = (key) => catalog.stages.find((w) => w.key === key)
const report = (f, state = f.st) => buildResult(state, f.ctx, [])
function fight(cfg = {}, actors = [1105], gear = []) {
  return setup(actors, {
    gear,
    cycles: 2,
    enemy: { count: 1, maxHp: 300, toughness: 300, gluttony: true, defeatAll: true, spd: 100, ...cfg },
    options: { details: true },
  })
}
function strike(f, target = 'single', n = 1) {
  const m = f.ctx.members[0],
    hit = { target, dmgType: 'basic', scaling: 'atk', element: 'Thunder', mult: 1 }
  return castSkill(
    f.st,
    f.ctx,
    0,
    { ...m.skills.basic, hits: Array(n).fill(hit), toughness: {}, spCost: 0 },
    'A',
    { noSP: true, noEnergy: true },
  )
}

test('stage 30127112 assigns Gluttony II to exactly the two marked enemies', () => {
  assert.deepEqual(
    catalog.stages.flatMap((w) => w.positions.filter((p) => p.foe.gluttony).map((p) => [w.key, p.id])),
    [
      ['11.2.1', 1003010],
      ['11.2.2', 4034010],
    ],
  )
  const p = node('11.2')
  close(totalHP(p.enemy), 598166 + 1076699 + 3888080 + 239266.4 + 1399708.8)
  assert.equal(totalHP(withWave(p, wave('11.2.2')).enemy), 1944040)
})
test('an extra bar appears once at the action boundary preserving DoT, clock, control and the initial branch', () => {
  const f = fight()
  f.st.av = 35
  f.st.enemy.toughness = 211
  f.st.enemy.debuffs.push({ key: 'tracked', remaining: 3 })
  f.st.enemy.dots = [{ position: 0, remaining: 2 }]
  const before = cloneState(f.st)
  strike(f, 'single', 2)
  const r = report(f)
  assert.equal(r.total, 900)
  assert.equal(r.reinforcements.effective, 300)
  assert.equal(r.byTarget[0].hpLeft, 120)
  assert.equal(r.byTarget[0].invasion.hp, 120)
  assert.equal(f.st.enemy.nextAv, before.enemy.nextAv)
  assert.equal(f.st.enemy.toughness, 211)
  assert.equal(f.st.enemy.debuffs.at(-1).key, 'tracked')
  assert.equal(f.st.enemy.dots.length, 1)
  assert.equal(f.st.units[0].energy, 0)
  assert.equal(r.reachedAt, null)
  assert.deepEqual(r.timeline.at(-1).invasion, { hp: 120, overkill: 600 })
  assert.equal(combatView(before, f.ctx).enemyCfg.maxHp, 300)
  assert.equal(combatView(cloneState(f.st), f.ctx).enemyCfg.maxHp, 120)
  f.st.av = 59
  strike(f)
  const done = report(f)
  assert.equal(done.reachedAt, 59)
  assert.equal(done.byTarget[0].invasion.suppressed, 60)
  assert.equal(done.byTarget[0].hpLeft, 0)
  assert.equal(done.reinforcements.effective, 360)
  assert.equal(done.reinforcements.overkill, 990)
  assert.equal(done.reinforcements.selfLoss, 60)
  assert.equal(done.reinforcements.removedHP, 420)
  assert.equal(done.timeline.at(-1).defeat.overkill, 390)
  assert.equal(f.st.units[0].energy, 10)
})
test('a boss first changes phase, then gains 72 percent and pays half even on an enormous overkill', () => {
  const f = fight({ nextPhase: 'embers' })
  strike(f)
  assert.equal(report(f).byTarget[0].hpLeft, 300)
  strike(f)
  assert.equal(report(f).byTarget[0].hpLeft, 216)
  assert.equal(f.st.units[0].energy, 0)
  strike(f)
  const r = report(f)
  assert.deepEqual(
    r.timeline.map((e) => e.action),
    ['A', 'phase', 'A', 'invasion', 'A', 'defeat'],
  )
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.reinforcements.effective, 708)
  assert.equal(r.reinforcements.removedHP, 816)
  assert.equal(f.st.units[0].energy, 10)
})
test('overkill example at level II, a five-million blow on one million HP credits half a million', () => {
  const f = fight({ maxHp: 2500000 })
  const m = f.ctx.members[0]
  const big = () =>
    castSkill(
      f.st,
      f.ctx,
      0,
      {
        ...m.skills.basic,
        hits: [
          { target: 'single', dmgType: 'basic', scaling: 'atk', element: 'Thunder', mult: 5000000 / 450 },
        ],
        toughness: {},
        spCost: 0,
      },
      'A',
      { noSP: true, noEnergy: true },
    )
  big()
  assert.equal(report(f).byTarget[0].hpLeft, 1000000)
  big()
  const r = report(f)
  assert.equal(r.total, 10000000)
  assert.equal(r.reinforcements.effective, 3000000)
  assert.equal(r.reinforcements.selfLoss, 500000)
  assert.equal(r.reinforcements.overkill, 7000000)
})
test('separate losses are capped as each hit lands and echo damage uses the reduced new maximum', () => {
  const f = fight({ maxHp: 4500, turbulence: 'echo' })
  strike(f, 'single', 7)
  strike(f)
  // Echo also buffs each Basic from 450 to 675. 1800 - 2 × 675 = 450.
  assert.equal(report(f).byTarget[0].hpLeft, 450)
  assert.equal(report(f).reinforcements.selfLoss, 675)
  f.st.echo.charge = 1
  f.st.enemy.nextAv = f.st.units[0].nextAv = 160
  advance(f.st, f.ctx)
  const r = report(f)
  assert.equal(r.turbulence.damage, 36)
  assert.equal(r.byTarget[0].hpLeft, 378)
  assert.equal(r.byTarget[0].invasion.suppressed, 711)
  strike(f)
  const ledger = report(f).reinforcements
  assert.equal(ledger.effective, 5400)
  assert.equal(ledger.selfLoss, 900)
})
test('simultaneous phase, elimination and invasion can move a living enemy into focus', () => {
  const side = { level: 80, spd: 120, res: { Thunder: 0 }, weak: [], maxHp: 300, toughness: 300 }
  const f = fight({
    gluttony: false,
    count: 3,
    sides: [
      { ...side, gluttony: true },
      { ...side, nextPhase: 'embers' },
    ],
  })
  strike(f, 'aoe')
  const r = report(f)
  assert.deepEqual(
    r.byTarget.map((t) => t.hpLeft),
    [0, 120, 300],
  )
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.timeline.find((e) => e.invasion).position, 1)
  assert.equal(r.timeline.find((e) => e.phase).position, 2)
  assert.equal(f.st.units[0].energy, 10)
  assert.equal(combatView(f.st, f.ctx).foes[f.st.field.slots.indexOf(1)].cfg.maxHp, 120)
  strike(f, 'aoe')
  assert.equal(report(f).reinforcements.defeats, 3)
})
test('endless replacements and practice targets never gain this bar', () => {
  for (const reinforcements of [undefined, { goal: 3, energy: 10 }]) {
    const f = fight({ defeatAll: false, reinforcements })
    strike(f)
    assert.ok(!report(f).timeline.some((e) => e.invasion))
  }
})
test('two waves in reports and optimization preserve positions and the complete HP denominator', () => {
  const p = node('11.2')
  p.battle.cycles = 7
  p.enemy.maxHp = p.enemy.sides[0].maxHp = p.enemy.nextWave.foes[0].maxHp = 100
  const r = run(p)
  inspectReport(r, p)
  assert.deepEqual(
    r.timeline.filter((e) => e.invasion).map((e) => [e.wave, e.position, e.invasion.hp]),
    [
      [1, 0, 40],
      [2, 2, 72],
    ],
  )
  assert.equal(r.reinforcements.defeats, 3)
  assert.equal(r.reinforcements.removedHP, 512)
  const brief = clearNode(p)
  assert.equal(brief.hp, 512)
  assert.equal(brief.progress, 1)
  assert.equal(rank(p, 0, [p.team[0]]).rows[0].spentCycles, r.spentCycles)
})
