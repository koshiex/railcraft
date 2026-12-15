// A cross-product consistency test. Numerical event checks live in
// test/equipment-events.test.js and the corresponding character tests.
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { identity } from '../shared/schema.js'
import { inspectReport } from './inspect-report.mjs'

const base = presets[0].profile
let cases = 0,
  maxDrift = 0,
  failures = 0
for (const { id } of catalog.characters) {
  const team = [
    id,
    ...['1220', '1202', '1105', '1205'].filter((t) => identity(t) !== identity(id)).slice(0, 3),
  ].map(makeMember)
  const profile = {
    ...base,
    team,
    enemy: {
      ...catalog.enemies.at(-1),
      count: 3,
      maxHp: 120000,
      incoming: { target: 'all', energy: 10, hpLoss: 0.25 },
    },
    battle: { ...base.battle, cycles: 2 },
    options: { ...base.options, beamWidth: 1, ignoreConditions: false, techniques: true },
  }
  for (const set of catalog.relics) {
    const { pair: _, ...relics } = makeMember(id).relics
    team[0].relics = { ...relics, [set.kind === 'cavern' ? 'set4' : 'set2']: set.id }
    cases++
    try {
      maxDrift = Math.max(maxDrift, inspectReport(run(profile)))
    } catch (error) {
      failures++
      if (failures <= 20) console.error({ id, set: set.id }, error.message)
    }
  }
}
console.log({ characters: catalog.characters.length, sets: catalog.relics.length, cases, failures, maxDrift })
assert.equal(failures, 0)
assert.equal(cases, catalog.characters.length * catalog.relics.length)
