import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { trials, attempt } from '../server/trials.js'
import { clearNode, configuration, run } from '../server/model.js'
import { catalog, presets } from '../server/catalog.js'
import { withWave, withNode } from '../shared/hall.js'
import { rankingScore } from '../shared/objective.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const stage = catalog.stages.find((w) => w.key === '11.1.2')
const profile = withWave(presets[0].profile, stage, 0, false, true)
const hp = 7177992
const first = 7000 / 170
function fixture(change = {}, ids = [1105]) {
  return setup(ids, {
    enemy: { ...configuration(profile).enemy, ...change },
    options: { details: true },
    stats: ids.map(() => ({ atk: 2120, spd: 12, critRate: 0, elementDmg: 0 })),
  })
}
function pass(f, av) {
  f.st.units[0].nextAv = av
  advance(f.st, f.ctx)
}
function strike(f, base, position) {
  const h = {
    dmgType: 'basic',
    element: 'Thunder',
    mult: base / 900,
    scaling: 'atk',
    target: 'aoe',
    position,
  }
  return castSkill(
    f.st,
    f.ctx,
    0,
    { ...f.ctx.members[0].skills.basic, hits: [h], toughness: {}, spCost: 0 },
    'A',
    { noSP: true, noEnergy: true },
  )
}
const events = (f) => logToArray(f.st.log)
const result = (f) => buildResult(f.st, f.ctx)
test('First pair enters at 7000 / 170 even if the boss is slow or broken', () => {
  assert.equal(profile.enemy.behavior, 'zandar')
  const f = fixture({ spd: 40 })
  f.st.enemy.broken = true
  pass(f, first - 0.01)
  assert.equal(f.st.enemy.sides.length, 0)
  const other = { ctx: f.ctx, st: cloneState(f.st) }
  pass(f, first + 0.01)
  const call = events(f).find((e) => e.arrivals)
  close(call.av, first)
  assert.equal(call.arrivals.length, 2)
  assert.equal(f.st.enemy.broken, true)
  assert.equal(other.st.enemy.sides.length, 0)
  assert.equal(f.ctx.enemyCount, 1)
  assert.equal(combatView(f.st, f.ctx).enemyCount, 3)
  for (const side of f.st.enemy.sides) {
    close(side.nextAv, first + 10000 / 132)
    assert.equal(side.toughness, 90)
  }
  const r = result(f)
  assert.equal(r.byTarget[0].hpLeft, hp)
  assert.deepEqual(
    r.byTarget.slice(1, 3).map((t) => t.hpLeft),
    [155523, 155523],
  )
  assert.ok(r.byTarget.slice(3).every((t) => t.waiting && t.hpLeft === 0))
})
test('Defeating adds earns kill credit but cannot increase the floor score', () => {
  const f = fixture()
  pass(f, 42)
  strike(f, 200000)
  const r = result(f)
  assert.equal(r.reinforcements.goal, 1)
  assert.equal(r.reinforcements.defeats, 0)
  assert.equal(r.reinforcements.minionKills, 2)
  close(r.reinforcements.minionDamage, 311046)
  close(rankingScore(r), 160000)
  close(r.byTarget[0].hpLeft, hp - 160000)
  close(r.reinforcements.effective, 471046)
  assert.equal(f.st.enemy.sides.length, 0)
  assert.deepEqual(
    events(f)
      .filter((e) => e.defeat?.minion)
      .map((e) => e.defeat.energy),
    [10, 10],
  )
  assert.ok(f.st.reachedAt == null)
})
test('Boss kill dismisses living minions without overkill or free energy', () => {
  const f = fixture()
  pass(f, 44)
  strike(f, 50000)
  strike(f, 2 * hp, 0)
  const r = result(f)
  assert.equal(r.reachedAt, 44)
  assert.equal(r.reinforcements.defeats, 1)
  close(r.reinforcements.minionDamage, 100000)
  close(rankingScore(r), hp)
  assert.equal(events(f).filter((e) => e.defeat).length, 1)
  assert.ok(
    r.byTarget.slice(1, 3).every((t) => t.minion.dismissed && t.minion.dismissedHP === 105523 && !t.hpLeft),
  )
})
test('Static Zandar and other modes stay static, with the approximation visible', () => {
  const p = withWave(presets[0].profile, stage)
  const r = run(p)
  assert.equal(r.byTarget.length, 1)
  assert.ok(r.warnings.some((w) => w.includes('Зандар')))
  inspectReport(r, p)
  for (const change of [{ behavior: undefined }, { mode: 'locked' }, { nextPhase: 'embers' }]) {
    const f = fixture(change)
    pass(f, 110)
    assert.equal(f.st.enemy.sides.length, 0)
  }
})

test('Two timed pairs create exactly one transition at 100 AV. No new bar or kill rewards', () => {
  const f = fixture({ extraVuln: 0.3 })
  pass(f, 99.99)
  strike(f, 1000, 0)
  close(f.st.enemy.damage, 1040)
  f.st.enemy.broken = true
  f.st.enemy.toughness = 0
  pass(f, 100.01)
  const calls = events(f).filter((e) => e.arrivals)
  assert.deepEqual(
    calls.map((e) => e.av),
    [41.18, 100, 100],
  )
  const change = calls.at(-1)
  assert.equal(change.zandar.mode, 'disputation')
  assert.equal(change.zandar.vulnerability, 0.5)
  assert.equal(f.st.enemy.broken, false)
  assert.equal(f.st.enemy.toughness, 600)
  assert.equal(f.st.enemy.sides.length, 4)
  const ctx = combatView(f.st, f.ctx)
  assert.deepEqual(
    ctx.foes.slice(1).map((t) => t.cfg.id),
    [403201002, 403203002, 403201002, 403201002],
  )
  assert.deepEqual(
    change.arrivals.map((e) => e.paid),
    [71780, 71780, 81350.4, 71780],
  )
  const r = result(f)
  assert.equal(r.reinforcements.minionKills, 0)
  assert.equal(r.reinforcements.defeats, 0)
  close(rankingScore(r), 1040)
  assert.equal(r.byTarget[0].hpLeft, hp - 1040)
  assert.equal(r.byTarget.filter((t) => t.minion?.dismissed).length, 4)
  strike(f, 1000, 0)
  close(f.st.enemy.damage, 1040 + 1440)
})
test('Replacements keep their positions. Only the tenth death cycles the mode and grants another 50 percentage points', () => {
  const f = fixture({ attacks: 'off' })
  pass(f, 101)
  for (let j = 1; j <= 10; j++) {
    const old = f.st.field.slots.slice()
    const place = 1 + (j % 4)
    strike(f, 400000, place)
    pass(f, 101 + j / 4)
    const r = result(f)
    assert.equal(r.reinforcements.minionKills, j)
    assert.equal(rankingScore(r), 0)
    if (j < 10) {
      assert.equal(f.st.enemy.sides.length, 4)
      assert.ok(f.st.enemy.sides.filter((e) => e.minion === 'axe').length <= 1)
      for (const [p, s] of f.st.field.slots.entries()) if (p !== place) assert.equal(s, old[p])
    }
  }
  assert.equal(f.st.enemy.sides.length, 0)
  const cycle = events(f)
    .filter((e) => e.zandar?.switched)
    .at(-1)
  assert.equal(cycle.zandar.mode, 'evolution')
  assert.equal(cycle.zandar.vulnerability, 1)
  strike(f, 1000, 0)
  close(f.st.enemy.damage, 1600)
  pass(f, 103.5 + first + 0.01)
  assert.equal(f.st.enemy.sides.length, 2)
  assert.ok(f.st.enemy.sides.every((e) => e.minion === 'warrior'))
})
test('AoE that kills all tracking enemies awards only the actual deaths and never counts remaining minions as a goal', () => {
  const f = fixture({ attacks: 'off' })
  pass(f, 101)
  strike(f, 1e8)
  const r = result(f)
  close(rankingScore(r), hp)
  assert.equal(r.reinforcements.minionKills, 4)
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.reachedAt, 101)
  assert.equal(events(f).at(-1).position, 0)
})

test('Two real memosprite summons advance the mode change to the first pair. Refreshing the existing sprite does not count again', () => {
  const f = fixture({}, [8007, 1402])
  f.cast('skill', 0)
  f.cast('skill', 0)
  assert.equal(f.st.enemy.zandarCount, 1)
  f.cast('skill', 1)
  assert.equal(f.st.enemy.zandarCount, 2)
  // Mem advances Aglaea. Resolve her pending action before the event.
  f.act()
  pass(f, first + 0.02)
  const transition = events(f).find((e) => e.zandar?.switched)
  close(transition.av, first)
  assert.equal(f.st.enemy.sides.length, 4)
  assert.equal(f.st.enemy.zandarSwitches, 1)
})
test('Consecutive ultimates can each kill a newly arrived minion without losing vacancies', () => {
  const f = fixture({ attacks: 'off' })
  pass(f, 101)
  strike(f, 400000, 1)
  strike(f, 400000, 1)
  assert.equal(f.st.enemy.sides.length, 4)
  assert.equal(f.st.enemy.zandarCount, 2)
  assert.equal(events(f).filter((e) => e.arrivals?.length === 1).length, 2)
})
test('11.1 formation never leaks optional HP into scoring and recreates each trial by seed', () => {
  const p = withNode(presets[3].profile, catalog.stages, '11.1')
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.options.beamWidth = 2
  p.battle.cycles = 5
  const r = run(p)
  inspectReport(r, p)
  const firstCall = r.timeline.find((e) => e.arrivals)
  close(firstCall.av, r.transition.at + first)
  assert.equal(firstCall.wave, 2)
  assert.equal(r.reinforcements.goal, 3)
  assert.ok(r.reinforcements.minionKills >= 10)
  const brief = clearNode(p)
  assert.equal(brief.hp, hp + 2)
  assert.equal(brief.total, r.total)
  assert.equal(brief.minionDamage, r.reinforcements.minionDamage)
  close(brief.progress, rankingScore(r) / brief.hp)
  const opts = { profile: p, seed: 17391 }
  const t = trials({ ...opts, iterations: 5 })
  for (let index = 0; index < 5; index++) {
    const replay = attempt({ ...opts, index })
    inspectReport(replay, p)
    assert.equal(t.totals[index], replay.total)
    assert.equal(t.reinforcements.removedHP[index], rankingScore(replay))
  }
})

// The isolated formation checks set the hero clock by hand. In a live
// run Antinomy interrupts it twice, including the mode change at 100 AV.
test('11.1.2 inserts hero decisions after both versions of Antinomy around the switch', () => {
  const f = fixture()
  advance(f.st, f.ctx)
  close(f.st.av, 94.69696969697)
  const first = events(f).at(-1)
  assert.equal(first.enemyMove.id, 404401003)
  assert.equal(first.incoming[0].antinomy.before, 85)
  assert.equal(f.st.units[0].energy, 90)
  f.act()
  assert.equal(f.st.units[0].energy, 85)
  advance(f.st, f.ctx)
  close(f.st.av, 100)
  assert.ok(events(f).some((e) => e.zandar?.switched))
  assert.equal(events(f).at(-1).enemyMove.id, 404401008)
  assert.equal(f.st.units[0].energy, 90)
})

test('Disputation takes 40% HP at entry plus 20% per actual action, extra turn cannot trigger itself', () => {
  const f = fixture({ attacks: 'off' })
  pass(f, 100.1)
  let r = result(f)
  const arrivals = events(f).find((e) => e.zandar?.switched).arrivals
  const slots = arrivals.map((x) => x.position)
  assert.equal(f.st.enemy.sides[0].turns, 2)
  assert.equal(f.st.enemy.sides[1].turns, 0)
  close(r.byTarget[slots[0]].hpLeft, 35890)
  close(r.byTarget[slots[1]].hpLeft, 107670)
  close(r.byTarget[slots[2]].hpLeft, 122025.6)
  close(r.byTarget[slots[3]].hpLeft, 107670)
  close(rankingScore(r), 0)
  pass(f, 138)
  r = result(f)
  assert.equal(f.st.enemy.sides[2].turns, 2)
  close(r.byTarget[slots[1]].hpLeft, 35890)
  close(r.byTarget[slots[2]].hpLeft, 122025.6)
  pass(f, 176)
  r = result(f)
  assert.equal(f.st.enemy.sides[0].turns, 4)
  close(r.byTarget[slots[0]].hpLeft, 1)
  close(r.byTarget[slots[2]].hpLeft, 40675.2)
  close(rankingScore(r), 0)
  assert.equal(r.reinforcements.minionKills, 0)
  assert.equal(r.total, 0)
  const paid = events(f).filter((e) => e.followerCost)
  assert.deepEqual(
    paid.map((e) => e.av),
    [100, 100, 137.88, 137.88, 175.76, 175.76, 175.76, 175.76],
  )
  assert.ok(paid.every((e) => e.damage === 0 && e.followerCost.hpLeft >= 1))
  assert.equal(paid.filter((e) => e.followerCost.extra).length, 4)
  strike(f, 100, 1)
  close(result(f).reinforcements.minionDamage, 1)
  assert.equal(result(f).reinforcements.minionKills, 1)
})
test('A frozen minion loses neither health nor an extra turn to an action it cannot take', () => {
  const f = fixture({ attacks: 'off' })
  pass(f, 101)
  const side = f.st.enemy.sides[2]
  const before = side.selfLoss
  side.skipFrozenTurn = true
  pass(f, 140)
  assert.equal(side.selfLoss, before)
  assert.equal(side.turns, 1)
  close(side.nextAv, 100 + 10000 / 132)
  pass(f, 180)
  assert.equal(side.turns, 3)
  close(side.selfLoss, 179450 * 0.8)
})
