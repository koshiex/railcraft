import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { castSkill, logToArray, advance } from '../vendor/engine2/sim.js'
import { catalog, presets } from '../server/catalog.js'
import { run, clearNode } from '../server/model.js'
import { trials, attempt } from '../server/trials.js'
import { withNode } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'
function scene(enemy = {}, sp = 0, team = [1105, 1002]) {
  return setup(team, {
    sp,
    stats: team.map((x, i) => ({ energyRegen: i ? 0 : 0.2 })),
    enemy: { prize: 'fortune', maxHp: 100, defeatAll: true, ...enemy },
    options: { details: true },
  })
}
function hit(f, slot, type = slot, options = {}) {
  const { st, ctx } = f
  const skill = {
    ...ctx.members[0].skills.basic,
    slot,
    toughness: {},
    spCost: 0,
    energyGain: 0,
    spGain: 0,
    hits: [{ target: 'single', scaling: 'atk', mult: 1, dmgType: type, ...options }],
  }
  castSkill(st, ctx, 0, skill, 'test', { noEnergy: true, noSP: true })
  return logToArray(st.log).filter((e) => e.defeat)
}
test('Fortune Seller gives a prize in addition to ordinary kill credit', () => {
  for (const [slot, sp, en] of [
    ['basic', 2, 0],
    ['enhancedBasic', 2, 0],
    ['skill', 0, 20],
    ['enhancedSkill', 0, 20],
    ['fua', 0, 20],
    ['memo', 0, 20],
    ['ult', 2, 20],
  ]) {
    const f = scene()
    const [e] = hit(f, slot)
    close(f.st.sp, sp)
    close(f.st.units[0].energy, 1.2 * (10 + en))
    close(f.st.units[1].energy, en)
    close(e.defeat.energy, 12)
    assert.deepEqual(e.defeat.prize, {
      sp,
      kind: sp ? (en ? 'both' : 'sp') : 'energy',
      energy: en
        ? [
            { charId: '1105', amount: 24 },
            { charId: '1002', amount: 20 },
          ]
        : [],
    })
  }
})
test('Fortune receipts show gains after caps, exclude custom resources, and leave other goals unchanged', () => {
  const f = scene({}, 4, [1105, 1002, 1308])
  const energy = f.st.units[2].energy
  f.st.units[1].energy = f.ctx.members[1].energyMax - 3
  const [e] = hit(f, 'ult')
  close(f.st.sp, 5)
  close(f.st.units[2].energy, energy)
  assert.deepEqual(e.defeat.prize, {
    kind: 'both',
    sp: 1,
    energy: [
      { charId: '1105', amount: 24 },
      { charId: '1002', amount: 3 },
    ],
  })
  const normal = scene({ prize: undefined })
  assert.equal(hit(normal, 'ult')[0].defeat.prize, undefined)
  close(normal.st.sp, 0)
  close(normal.st.units[1].energy, 0)
})
test('Highest recognized attack in a single turn is local to each enemy, cleared on replacement', () => {
  const f = scene({
    maxHp: 500,
    count: 2,
    sides: [{ maxHp: 80, spd: 20, level: 80, prize: 'fortune', toughness: 100, weak: [], res: {} }],
  })
  assert.equal(hit(f, 'ult', 'ult', { mult: 0.2 }).length, 0)
  const deaths = hit(f, 'basic', 'basic', { target: 'aoe', mult: 2 })
  assert.deepEqual(
    deaths.map((x) => x.defeat.prize.kind),
    ['both', 'sp'],
  )
  assert.equal(f.st.sp, 4)
  const g = scene({ defeatAll: false, reinforcements: { energy: 10, goal: 2 } })
  hit(g, 'ult')
  const [, second] = hit(g, 'basic')
  assert.equal(second.defeat.prize.kind, 'sp')
  assert.equal(g.st.units[1].energy, 20)
  const j = scene({ maxHp: 500 })
  hit(j, 'ult', 'ult', { mult: 0.2 })
  j.st.av += 10
  assert.equal(hit(j, 'basic', 'basic', { mult: 2 })[0].defeat.prize.kind, 'sp')
})
test('Natural DoT gives points, true damage alone gives no special prize', () => {
  const f = scene({ spd: 200 })
  f.st.enemy.dots.push({
    owner: 0,
    remaining: 2,
    hit: { target: 'single', scaling: 'atk', mult: 2, dmgType: 'dot' },
  })
  advance(f.st, f.ctx)
  const e = logToArray(f.st.log).find((x) => x.defeat)
  assert.equal(e.defeat.prize.kind, 'sp')
  close(f.st.sp, 2)
  const g = scene()
  assert.equal(hit(g, 'ult', 'true')[0].defeat.prize, undefined)
})
test('Both 3.2 and 8.2 preserve the two seller prizes and seed replay across wave transition', () => {
  for (const key of ['3.2', '8.2']) {
    const p = withNode(presets[0].profile, catalog.stages, key)
    assert.equal(p.enemy.sides.filter((x) => x.prize === 'fortune').length, 2)
    p.enemy.maxHp = 1
    for (const s of p.enemy.sides) s.maxHp = 1
    p.options.beamWidth = 2
    p.battle.cycles = 5
    const r = run(p)
    inspectReport(r, p)
    assert.equal(clearNode(p).total, r.total)
    const prizes = r.timeline.filter((e) => e.defeat?.prize)
    assert.equal(prizes.length, 2)
    assert.ok(prizes.every((e) => e.wave === 1 && e.av <= r.transition.at + 0.01))
    const input = { profile: p, seed: 75 }
    const s = trials({ ...input, iterations: 2 })
    for (const [index, value] of s.totals.entries()) assert.equal(attempt({ ...input, index }).total, value)
  }
})
