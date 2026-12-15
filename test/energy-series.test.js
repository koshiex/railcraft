import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { withNode } from '../shared/hall.js'
import { attempt, trials } from '../server/trials.js'
import { checkReplay } from '../web/series.ts'

function check(profile) {
  const seed = 1198,
    iterations = 8
  profile.options.beamWidth = 1
  const batch = trials({ profile, seed, iterations })
  assert.equal(batch.energyRuns.length, profile.team.length)
  const fights = batch.totals.map((_, index) => attempt({ profile, seed, index }))
  for (const [i, member] of profile.team.entries()) {
    const row = batch.energyRuns[i]
    assert.equal(row.charId, member.charId)
    const ults = fights.map((r) => r.timeline.filter((e) => e.action === 'Q' && e.charId === member.charId))
    assert.deepEqual(
      row.count,
      ults.map((a) => a.length),
    )
    assert.deepEqual(
      row.first,
      ults.map((a) => a[0]?.av ?? null),
    )
    assert.deepEqual(
      row.credits,
      fights.map((r) => r.byMember[i].enemyEnergy?.credited ?? 0),
    )
    assert.deepEqual(
      row.drained,
      fights.map((r) => r.byMember[i].enemyEnergy?.drained ?? 0),
    )
  }
  for (const [i, r] of fights.entries()) checkReplay(r, batch, i)
  for (const key of ['count', 'first', 'credits', 'drained']) {
    const modified = structuredClone(batch)
    modified.energyRuns[0][key][0] += 100
    assert.throws(() => checkReplay(fights[0], modified, 0), /отличается/)
  }
  return batch
}
test('attempts round-trip the exact energy distribution and first ultimate for every character', () => {
  const batch = check(structuredClone(presets[1].profile))
  assert.ok(batch.energyRuns.some((x) => new Set(x.credits).size >= 2))
  // On this fast opener hit energy shifts the number of casts, not the first cast.
  assert.ok(batch.energyRuns.some((x) => new Set(x.count).size >= 2))
  const svarog = check(structuredClone(presets[3].profile))
  assert.ok(svarog.energyRuns.some((x) => new Set(x.first).size >= 2))
})
test('delays, opening ults at AV 0, disabled ults, shared gauges and one-sided drains survive replay', () => {
  const p = structuredClone(presets[9].profile)
  p.team[1].policy.ultMode = 'off'
  p.battle.cycles = 6
  p.team[3].policy.ultMode = 'asap'
  p.battle.startEnergyPct = 1
  const batch = check(withNode(p, catalog.stages, '6.2'))
  assert.ok(batch.energyRuns[1].first.every((t) => t === null))
  assert.ok(batch.energyRuns[3].first.every((t) => t === 0))
  assert.ok(batch.energyRuns.some((x) => x.drained.some((v) => v > 0)))
})
test('an intentionally passive profile has no enemy-energy samples', () => {
  const p = structuredClone(presets[1].profile)
  p.enemy.attacks = 'off'
  p.options.beamWidth = 1
  const r = trials({ profile: p, seed: 11, iterations: 2 })
  assert.equal(r.enemyEnergy, undefined)
  assert.equal(r.energyRuns, undefined)
})
