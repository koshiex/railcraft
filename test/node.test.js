import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { run, rank } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { paired } from '../web/series.ts'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import * as hall from '../shared/hall.js'
import * as formation from '../shared/formation.js'
import * as objective from '../shared/objective.js'

export const node = (key = '7.1', i = 0, opts = {}) =>
  hall.withNode(structuredClone(presets[i].profile), catalog.stages, key, opts)

test('All 24 two-wave encounters preserve exact stage IDs and keep the two focus selections independent', () => {
  const before = structuredClone(catalog.stages)
  for (let floor = 1; floor <= 12; floor++)
    for (const half of [1, 2]) {
      const key = floor + '.' + half
      const stages = catalog.stages.filter((w) => w.key.startsWith(key + '.'))
      for (const focus of stages[0].positions.length === 2 ? [0, 1] : [hall.focusOf(stages[0])])
        for (const nextFocus of stages[1].positions.length === 2 ? [0, 1] : [hall.focusOf(stages[1])]) {
          const p = validateProfile(node(key, 0, { focus, nextFocus }), catalog)
          const e = p.enemy,
            match = hall.waveMatch(catalog.stages, e)
          assert.equal(match.stage.key, key + '.1')
          assert.equal(match.next.key, key + '.2')
          assert.equal(match.focus, focus)
          assert.equal(match.nextFocus, nextFocus)
          assert.equal(e.mode, stages[0].mode)
          assert.equal(e.nextWave.mode, stages[1].mode)
          assert.equal(e.defeatAll, true)
          assert.equal(e.name, stages[0].positions[focus].foe.name)
          assert.equal(e.nextWave.foes[0].name, stages[1].positions[nextFocus].foe.name)
          assert.equal(e.turbulence, 'echo')
          assert.equal(objective.defeatGoal(e), stages[0].positions.length + stages[1].positions.length)
          assert.equal(formation.encounter(e).length, objective.defeatGoal(e))
          e.nextWave.foes[0].maxHp += 1
          assert.equal(hall.waveMatch(catalog.stages, e), undefined)
        }
    }
  assert.deepEqual(before, catalog.stages)
})
test('Custom encounter validates the next wave too and drops unrelated battle goals', () => {
  const p = node('7.1', 0, { echo: false })
  assert.equal(p.enemy.turbulence, undefined)
  assert.equal(p.battle.targetDamage, undefined)
  assert.equal(formation.totalHP(p.enemy), 873327)
  const invalid = (patch) => () => {
    const v = structuredClone(p)
    patch(v.enemy, v.enemy.nextWave.foes, v.enemy.nextWave.foes[0])
    validateProfile(v, catalog)
  }
  for (const change of [
    (e) => delete e.defeatAll,
    (e) => (e.reinforcements = { goal: 1, energy: 5 }),
    (e) => (e.nextWave.foes = []),
    (e, f) => f.push(f[0], f[0], f[0], f[0]),
    (e, f, m) => delete m.maxHp,
    (e, f, m) => (m.weak = ['Fire', 'Fire']),
    (e, f, m) => (m.nextWave = { foes: [m.name] }),
    (e, f, m) => Object.assign(m, { boss: true, elite: false }),
  ])
    assert.throws(invalid(change))
  assert.throws(() => node('12.1.1'))
  assert.throws(() => node('13.1'))
  assert.throws(() => node('7.1', 0, { nextFocus: 4 }))
  const single = hall.withWave(p, catalog.stages[0])
  assert.equal(single.enemy.nextWave, undefined)
})
test('Resetting the unfinished cycle can clear in zero cycles even when real total AV exceeds 150', () => {
  const first = objective.transitionAt(120)
  assert.equal(first.spent, 0)
  assert.equal(objective.spentCycles(250, first), 0)
  assert.equal(objective.spentCycles(270, first), 0)
  assert.equal(objective.spentCycles(270.0001, first), 1)
  assert.equal(objective.spentCycles(180, objective.transitionAt(170)), 1)
  const mid = objective.transitionAt(212.5)
  assert.deepEqual(mid, { at: 212.5, spent: 1 })
  assert.deepEqual(objective.cycleEnds(4, mid), [150, 362.5, 462.5, 562.5])
  assert.deepEqual(objective.cycleEnds(3), [150, 250, 350])
  assert.equal(objective.spentCycles(null, mid), null)
  const reports = [
    [160, 1, 600],
    [null, null, 900],
    [250, 0, 100],
    [250, 0, 200],
    [240, 0, 100],
  ].map(([reachedAt, spentCycles, total], index) => ({ index, reachedAt, spentCycles, total }))
  assert.deepEqual(
    reports.toSorted(objective.rankOrder).map((r) => r.index),
    [4, 3, 2, 0, 1],
  )
})

test('Time, damage and positions are consistent for every two-wave encounter', () => {
  for (let floor = 1; floor <= 12; floor++)
    for (const half of [1, 2]) {
      const p = node(floor + '.' + half)
      p.options.beamWidth = 2
      p.battle.cycles = 3
      const r = run(p)
      assert.equal(r.reinforcements.goal, objective.defeatGoal(p.enemy))
      assert.equal(r.spentCycles == null, r.reachedAt == null)
      assert.ok(
        r.warnings.some((w) => w.includes(floor + '.' + half + '.2')),
        floor + '.' + half,
      )
      assert.ok(!r.warnings.some((w) => w.includes('без переходов')))
      inspectReport(r, p)
      if (floor === 1 && half === 1) {
        assert.ok(r.transition)
        assert.ok(r.reachedAt != null)
        assert.equal(r.reinforcements.effective, formation.totalHP(p.enemy))
      }
    }
})
test('A repeating trial and its expected-damage pilot agree on the clock convention', () => {
  const profile = node('7.1')
  profile.options.beamWidth = 4
  const opts = { profile, seed: 1222 }
  const s = trials({ ...opts, iterations: 8 })
  assert.equal(s.reinforcements.goal, 5)
  const r = run(profile)
  assert.equal(s.baseline, r.total)
  const comparison = rank(profile, 0, [profile.team[0]])
  for (const row of comparison.rows) {
    assert.equal(row.spentCycles, r.spentCycles)
    assert.equal(row.reachedAt, r.reachedAt)
  }
  for (let index = 0; index < 8; index++) {
    const sample = attempt({ ...opts, index })
    assert.ok(sample.transition)
    inspectReport(sample, profile)
    assert.equal(sample.reachedAt, s.reachedAt[index])
    assert.equal(sample.spentCycles, s.spentCycles[index])
    assert.equal(sample.total, s.totals[index])
    assert.equal(sample.reinforcements.effective, s.reinforcements.effective[index])
  }
})
test('In paired series a zero cycle clear wins even with greater real elapsed AV', () => {
  const a = { totals: [400, 410], reachedAt: [165, 170], spentCycles: [1, 1] }
  const b = { totals: [390, 400], reachedAt: [250, 210], spentCycles: [0, 0] }
  assert.equal(paired(a, b).wins, 2)
  assert.equal(paired(a, b).averageCycles, 0)
})

test('CLI --node round-trips either both focuses or defaults and rejects ambiguous arguments', () => {
  const cli = (...args) =>
    spawnSync(process.execPath, ['server/cli.js', '--node', ...args], {
      input: JSON.stringify(presets[0].profile),
      encoding: 'utf8',
    })
  for (const [args, opts] of [
    [['7.1'], {}],
    [['7.1', '1', '0'], { focus: 1, nextFocus: 0 }],
  ]) {
    const out = cli(...args)
    assert.equal(out.status, 0, out.stderr)
    assert.deepEqual(
      JSON.parse(out.stdout),
      JSON.parse(JSON.stringify(validateProfile(node('7.1', 0, opts), catalog))),
    )
  }
  for (const args of [['7.1', '0'], ['7.1', '4', '0'], ['3.3'], ['12.2', '1.4', 'abc']])
    assert.equal(cli(...args).status, 1)
})
