// Full-rotation repeatability, attribution, and faithful trial replays.
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { attempt, trials } from '../server/trials.js'
import { run } from '../server/model.js'
import { inspectReport } from './inspect-report.mjs'

let series = 0,
  runs = 0,
  replays = 0,
  failures = 0
function check(p, iterations, seed) {
  const profile = structuredClone(p)
  profile.options.beamWidth = 4
  try {
    const r = trials({ profile, iterations, seed })
    runs += iterations
    series++
    assert.equal(run(profile).total, r.baseline)
    assert.ok(r.totals.every((n) => n >= 0 && Number.isFinite(n)))
    assert.equal(r.totals[r.minimum], Math.min(...r.totals))
    assert.equal(r.totals[r.maximum], Math.max(...r.totals))
    assert.equal(
      r.histogram.reduce((s, h) => s + h.count, 0),
      iterations,
    )
    for (const index of new Set([r.minimum, r.maximum, Math.floor(iterations / 2)])) {
      const report = attempt({ profile, seed, index })
      replays++
      inspectReport(report)
      assert.equal(report.total, r.totals[index])
      assert.equal(report.reachedAt, r.reachedAt?.[index])
      assert.equal(report.reinforcements?.defeats, r.reinforcements?.defeats[index])
      assert.equal(report.reinforcements?.effective, r.reinforcements?.effective[index])
      assert.equal(report.search.index, index)
    }
  } catch (error) {
    failures++
    if (failures <= 10) console.error({ team: profile.team.map((m) => m.charId), seed }, error.message)
  }
}
for (const { id, member } of catalog.characters) {
  const p = structuredClone(presets[0].profile)
  p.team = [{ ...member, eidolon: 6 }]
  p.enemy = {
    ...catalog.enemies.at(-1),
    count: 3,
    maxHp: 180000,
    incoming: { target: 'all', hpLoss: 0.2, energy: 10 },
  }
  p.options.techniques = true
  check(p, 16, Number(id))
}
for (const [i, { profile }] of presets.entries()) {
  check(profile, 64, i)
  const p = structuredClone(profile)
  p.team.forEach((m) => {
    m.eidolon = 6
    m.policy.ultMode = 'auto'
  })
  p.enemy.count = 5
  p.enemy.incoming = { target: 'all', hpLoss: 0.1, energy: 10 }
  p.options.techniques = true
  check(p, 32, i + 100)
}
console.log({ series, runs, replays, failures })
assert.equal(failures, 0)
