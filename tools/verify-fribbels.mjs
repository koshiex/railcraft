// Public optimizer demo, referenced in README. Private files are not needed.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { parseInventory, projectSpeed } from '../shared/inventory.js'
import { catalog, presets } from '../server/catalog.js'
import { rank, run } from '../server/model.js'
import { scanTeams } from '../web/floor-teams.ts'
import { defaults, scanCandidates } from '../web/scan.ts'
if (!process.argv[2]) throw Error('Нужен путь к sample-save.json из README')
const bytes = readFileSync(process.argv[2])
assert.equal(
  createHash('sha256').update(bytes).digest('hex'),
  '3f4402243f72560e5798c5ceb451d0a75fee6e87169e00a98bb437170c5796bb',
  'Используйте указанный снимок Fribbels',
)
const file = JSON.parse(bytes)
const data = parseInventory(file, catalog)
assert.equal(data.characters.length, 8)
assert.equal(data.items.length, 124)
assert.equal(data.cones.length, 0)
assert.equal(Object.keys(data.configuredCones).length, 8)
assert.equal(data.speedBounds.rows.length, 43)
const ids = new Set(data.items.map((x) => x.id))
assert.deepEqual(
  file.relics.flatMap((r, i) => (r.grade === 5 && !ids.has(r.id) ? [i + 1] : [])),
  [67, 70],
)
for (const model of ['low', 'high']) {
  const inv = projectSpeed(data, model)
  const { available } = scanTeams(catalog, inv)
  assert.equal(available.length, 5)
  const p = structuredClone(presets[0].profile)
  p.battle.cycles = 3
  Object.assign(p.options, { techniques: false, ignoreConditions: false, critMode: 'expected', beamWidth: 8 })
  for (const m of available) assert.ok(run({ ...p, team: [m] }).total > 0)
  p.team = ['1102', '1217'].map((id) => available.find((m) => m.charId === id))
  const opts = {
    ...defaults,
    limit: 1024,
    minLevel: 12,
    caves: ['108', '108'],
    planar: '309',
    mains: {
      feet: ['atkPct', 'spd'],
      body: ['critRate', 'critDmg'],
      sphere: ['dmgBonus_Quantum'],
      rope: ['atkPct'],
    },
    locked: true,
  }
  const { total, variants, truncated } = scanCandidates(catalog, p, 0, inv, opts, [])
  assert.equal(scanCandidates(catalog, p, 0, inv, { ...opts, locked: false }, []).total, 1)
  assert.equal(total, 800)
  assert.equal(variants.length, 799)
  assert.equal(truncated, false)
  const start = run(p)
  let best = 0,
    winner
  for (let j = 0; j < variants.length; j += 32) {
    const batch = variants.slice(j, j + 32)
    const r = rank(
      p,
      0,
      batch.map((x) => x.m),
    )
    assert.equal(r.baseline, start.total)
    for (const row of r.rows)
      if (row.total > best) {
        best = row.total
        winner = batch[row.index].m
      }
  }
  assert.equal(run({ ...p, team: [winner, p.team[1]] }).total, best)
  console.log({ model, total, baseline: start.total, best })
}
