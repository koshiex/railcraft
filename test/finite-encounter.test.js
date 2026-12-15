import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, catalog } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { withWave } from '../shared/hall.js'
import { run, rank } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { rankingScore } from '../shared/objective.js'

function sample(key = '1.1.1', i = 0) {
  const p = withWave(
    structuredClone(presets[i].profile),
    catalog.stages.find((w) => w.key === key),
  )
  p.enemy.defeatAll = true
  return p
}
test('Elimination needs actual HP and excludes incompatible victory goals', () => {
  const p = sample()
  assert.equal(validateProfile(p, catalog).enemy.defeatAll, true)
  const err = (changes) => () => validateProfile({ ...p, enemy: { ...p.enemy, ...changes } }, catalog)
  assert.throws(err({ maxHp: undefined }), /HP/)
  assert.throws(err({ sides: [{ ...p.enemy.sides[0], maxHp: undefined }, null] }), /HP/)
  assert.throws(err({ turbulence: undefined, reinforcements: { energy: 10, goal: 7 } }), /подкреплен/i)
  assert.throws(
    () => validateProfile({ ...p, battle: { ...p.battle, targetDamage: 1 } }, catalog),
    /цель|урон/i,
  )
})
test('The time of the last defeat and capped damage agree in solver, equipment rank and reproducible attempts', () => {
  for (const key of ['1.1.1', '6.1.2', '12.1.1', '12.2.2']) {
    const p = sampleWithBeam(key)
    const r = run(p)
    inspectReport(r, p)
    const waves = r.reinforcements
    assert.equal(waves.goal, p.enemy.count)
    assert.equal(waves.finite, true)
    if (key === '1.1.1') {
      assert.ok(r.reachedAt != null)
      assert.equal(waves.effective, 80477 + 2 * 10462)
      assert.equal(waves.defeats, 3)
      assert.ok(r.byTarget.every((f) => f.hpLeft === 0))
    }
    if (key === '12.2.2') assert.equal(r.reachedAt, null)
    const alt = { ...p.team[0], eidolon: 6 }
    const ranking = rank(p, 0, [p.team[0], alt])
    for (const row of ranking.rows) {
      const source = row.index === 1 ? run({ ...p, team: [alt, ...p.team.slice(1)] }) : r
      assert.equal(row.total, source.total)
      assert.equal(row.reachedAt, source.reachedAt)
      assert.equal(row.reinforcements.effective, source.reinforcements.effective)
      if (key === '12.2.2') {
        const boss = source.byTarget[0]
        assert.equal(rankingScore(row), Math.round(10 * (p.enemy.maxHp * boss.phase - boss.hpLeft)) / 10)
        assert.ok(source.reinforcements.copyDamage > 0)
      } else if (key === '12.1.1') {
        const [left, right] = source.byTarget
        const removed = p.enemy.maxHp + p.enemy.sides[0].maxHp - left.hpLeft - right.hpLeft
        // Only the two mandatory HP bars count towards completion. Two
        // independently rounded remainders allow one tenth of drift.
        assert.ok(Math.abs(rankingScore(row) - removed) < 0.11)
        assert.ok(source.reinforcements.minionDamage > 0)
      } else assert.equal(rankingScore(row), source.reinforcements.effective)
    }
    const seed = 11982
    const batch = trials({ profile: p, iterations: 4, seed })
    assert.equal(batch.baseline, r.total)
    assert.equal(batch.reinforcements.goal, p.enemy.count)
    for (let index = 0; index < 4; index++) {
      const replay = attempt({ profile: p, index, seed })
      inspectReport(replay, p)
      assert.equal(batch.reachedAt[index], replay.reachedAt)
      assert.equal(batch.totals[index], replay.total)
      assert.equal(batch.reinforcements.effective[index], replay.reinforcements.effective)
    }
    assert.deepEqual(p, sampleWithBeam(key))
  }
  function sampleWithBeam(key) {
    const p = sample(key)
    p.options.beamWidth = 4
    // Both E0 and E6 must play through the first copy spawn and hit a
    // copy for the boss-only scoring assertion to be meaningful.
    if (key === '12.2.2') p.battle.cycles = 4
    return p
  }
})
test('Finite waves keep stable positions and never hit dead slots in subsequent actions for every example', () => {
  for (let i = 0; i < presets.length; i++) {
    const p = sample('2.2.1', i)
    p.enemy.incoming = { target: 'all', energy: 10, hpLoss: 0.03 }
    p.options.beamWidth = 2
    const r = run(p)
    inspectReport(r, p)
    const gone = new Set()
    for (const e of r.timeline) {
      if (e.defeat) {
        assert.ok(!gone.has(e.position))
        gone.add(e.position)
      }
      for (const n of gone) {
        assert.equal(e.targetDamage[n], 0)
        assert.equal(e.targetBars[n], 0)
      }
    }
  }
})

test('Aha E6, mixed targets, trials and a replay use the same occupied HP ledger', () => {
  const p = sample(
    '1.1.1',
    presets.findIndex((v) => v.profile.team.some((m) => m.charId === '1511')),
  )
  p.team.find((m) => m.charId === '1511').eidolon = 6
  const r = run(p)
  inspectReport(r, p)
  assert.equal(r.reinforcements.entryLoss, 20280.2)
  assert.equal(r.reinforcements.effective, 81120.8)
  assert.ok(r.warnings.some((w) => w.includes('Аха E6')))
  const sampled = attempt({ profile: p, seed: 25, index: 3 })
  inspectReport(sampled, p)
  assert.equal(sampled.reinforcements.effective, 81120.8)
})
