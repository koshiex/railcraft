// Offline consistency check, separate from the numerical references in
// test/cones.test.js and StarRailRes parameter checks in verify-data.mjs.
// Default: every legal wearer at S1 and S5. --ranks: both modes at S1…S5.
import assert from 'node:assert/strict'
import { inspectReport } from './inspect-report.mjs'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { identity } from '../shared/schema.js'

const full = process.argv.includes('--ranks')
const cases = full
  ? [1, 2, 3, 4, 5].flatMap((rank) => [
      [rank, false],
      [rank, true],
    ])
  : [
      [1, true],
      [5, false],
    ]
const base = presets[0].profile
const coverage = { tested: 0, partial: 0, base: 0 }
const seen = new Set()
let runs = 0,
  pairs = 0,
  failures = 0,
  specialized = 0,
  maxDrift = 0
for (const cone of catalog.lightcones) {
  assert.ok(Object.hasOwn(coverage, cone.support) && cone.note.trim(), 'missing passive coverage ' + cone.id)
  coverage[cone.support]++
  const users = catalog.characters.filter((ch) => ch.path === cone.path)
  assert.ok(users.length, 'no wearers for ' + cone.id)
  for (const id of cone.owners)
    assert.ok(
      users.some((ch) => ch.id === id),
      'invalid specialty ' + cone.id + ' / ' + id,
    )
  for (const ch of users) {
    seen.add(ch.id)
    pairs++
    if (cone.owners.includes(ch.id)) specialized++
    const teammates = ['1013', '1202', '1106', '1105']
      .filter((id) => identity(id) !== identity(ch.id))
      .slice(0, 3)
    for (const [rank, strict] of cases) {
      const team = [ch.id, ...teammates].map(makeMember)
      team[0].lightcone = { id: cone.id, superimposition: rank }
      const profile = {
        ...base,
        team,
        enemy: {
          ...base.enemy,
          count: 3,
          maxHp: 120000,
          incoming: { target: 'all', hpLoss: 0.15, energy: 5 },
        },
        battle: { ...base.battle, cycles: 2 },
        options: { ...base.options, beamWidth: 1, ignoreConditions: strict, techniques: strict },
      }
      runs++
      try {
        const report = run(profile)
        assert.equal(report.panels.length, 4)
        maxDrift = Math.max(maxDrift, inspectReport(report))
      } catch (error) {
        failures++
        console.error({ character: ch.id, cone: cone.id, rank, strict }, error.message)
      }
    }
  }
}
assert.equal(seen.size, catalog.characters.length, 'missing wearers')
console.log({
  cones: catalog.lightcones.length,
  characters: seen.size,
  pairs,
  specialized,
  coverage,
  runs,
  failures,
  maxDrift: Math.round(maxDrift * 100) / 100,
})
process.exitCode = failures ? 1 : 0
