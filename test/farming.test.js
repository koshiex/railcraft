import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { rank, run } from '../server/model.js'
import { parseShowcase } from '../shared/showcase.js'
import { validateProfile, substitute } from '../shared/schema.js'
import { SLOTS, MAINS, subValue } from '../shared/inventory.js'
import { avatar, output } from '../test-support/showcase.js'
import { farmVariants, farmDefaults, bestBySource, leadingSources } from '../web/farming.ts'

const c = catalog
function demo(individual = false) {
  const p = structuredClone(presets[0].profile)
  p.battle.cycles = 1
  p.team = p.team.slice(0, 1)
  p.team[0].policy.mode = 'skillFirst'
  if (individual) p.team[0].relics = { items: parseShowcase(output(avatar()), c).items }
  return p
}
const variants = (p, cfg = {}) => farmVariants(c, p, 0, { ...farmDefaults(c, p.team[0]), ...cfg })

test('a tie between locations ignores index, but respects time objectives and a stronger baseline', () => {
  const a = { index: 1, total: 600, reachedAt: 0 }
  const b = { ...a, index: 2 }
  const c = { ...b, index: 3, reachedAt: 45 }
  const base = { index: -1, total: 500, reachedAt: null }
  assert.deepEqual(leadingSources([a, b, c, base]), { count: 2, improves: true })
  assert.deepEqual(leadingSources([a, c, base]), { count: 1, improves: true })
  assert.deepEqual(leadingSources([{ ...a, index: -1 }, a, b, c]), { count: 2, improves: false })
  assert.deepEqual(leadingSources([base]), { count: 0, improves: false })
})

test('All 64 sets have a unique source for focused farming with correct rewards and Russian names', () => {
  const { farms } = c
  assert.equal(farms.length, 32)
  assert.equal(new Set(farms.map((f) => f.id)).size, 32)
  assert.equal(farms.filter((f) => f.kind === 'planar').length, 15)
  assert.deepEqual(farms.flatMap((f) => f.sets).sort(), c.relics.map((x) => x.id).sort())
  for (const f of farms) {
    assert.equal(f.power, 40)
    assert.equal(f.sets.length, 2)
    assert.match(f.name, /[А-ЯЁ]/)
    for (const id of f.sets) assert.equal(c.relics.find((x) => x.id === id).kind, f.kind)
  }
  for (const [name, sets] of [
    ['Путь провидения', ['106', '108']],
    ['Путь тайного актёра', ['133', '134']],
    ['Нежные речи', ['303', '305']],
    ['Драматические персонажи', ['329', '330']],
  ])
    assert.deepEqual(farms.find((f) => f.name === name).sets, sets)
})

test('Full set projections change only the chosen bonus and allow replacing 2+2 with four pieces', () => {
  const p = demo()
  const initial = structuredClone(p)
  const rows = variants(p)
  assert.equal(rows.length, 62)
  assert.ok(rows.every((v) => !['108', '311'].includes(v.setId)))
  for (const v of rows) {
    const r = v.m.relics
    const key = v.farm.kind === 'planar' ? 'set2' : 'set4'
    assert.deepEqual(r, { ...p.team[0].relics, [key]: v.setId })
    validateProfile(substitute(p, 0, v.m), c)
  }
  assert.deepEqual(p, initial)
  p.team[0].relics = { ...p.team[0].relics, set4: null, pair: ['108', '102'] }
  assert.equal(variants(p, { kind: 'cavern' }).length, 34)
  assert.equal(variants(p, { kind: 'planar' }).length, 29)
  assert.ok(variants(p, { kind: 'cavern' }).every((v) => !v.m.relics.pair))
  assert.ok(variants(p, { kind: 'planar' }).every((v) => v.m.relics.pair))
  assert.equal(variants(p, { mode: 'piece' }).length, 0)
  p.team[0].relics = null
  assert.equal(variants(p).length, 0)
})

test('Individual projections retain slots and stats but never change the set on a real item in place', () => {
  const p = demo(true)
  const orig = structuredClone(p)
  const items = p.team[0].relics.items
  const rows = variants(p, { mode: 'set' })
  assert.equal(rows.length, 62)
  for (const v of rows) {
    validateProfile(substitute(p, 0, v.m), c)
    const expected = v.farm.kind === 'planar' ? 2 : 4
    let n = 0
    for (const [i, item] of v.m.relics.items.entries()) {
      const old = items[i]
      if (item.id === old.id) assert.deepEqual(item, old)
      else {
        assert.deepEqual(item, { ...old, setId: v.setId, owner: null, locked: false, id: item.id })
        assert.ok(item.id.startsWith('sim-'))
        n++
      }
    }
    assert.equal(n, expected)
  }
  assert.deepEqual(p, orig)
})

test('Each simulated drop changes exactly one slot and uses 4 distinct legal substats, even when the main is a favorite', () => {
  const p = demo(true)
  const before = structuredClone(p)
  const opts = {
    mode: 'piece',
    priority: ['critRate', 'critDmg', 'spd', 'atkPct', 'hpPct'],
    distribution: '3221',
  }
  const rows = variants(p, opts)
  assert.equal(rows.length, 34 * 4 + 30 * 2)
  const keys = new Set()
  for (const v of rows) {
    const items = v.m.relics.items
    const changed = items.filter((x, i) => x.id !== p.team[0].relics.items[i].id)
    assert.equal(changed.length, 1)
    const [piece] = changed
    assert.ok(piece.id.startsWith('sim-'))
    keys.add(piece.slot + piece.setId)
    assert.equal(piece.setId, v.setId)
    assert.equal(piece.main, p.team[0].relics.items.find((x) => x.slot === piece.slot).main)
    assert.equal(piece.level, 15)
    assert.equal(piece.owner, null)
    assert.ok(!piece.locked)
    assert.equal(Object.keys(piece.subStats).length, 4)
    assert.ok(!Object.hasOwn(piece.subStats, piece.main))
    validateProfile(substitute(p, 0, v.m), c)
  }
  assert.equal(keys.size, rows.length)
  const body = rows
    .find((v) => v.slot === 'body' && v.setId === '108')
    .m.relics.items.find((x) => x.slot === 'body')
  assert.equal(body.main, 'critRate')
  assert.deepEqual(body.subStats, {
    critDmg: subValue('critDmg', 3, 3),
    spd: 4.6,
    atkPct: 0.07776,
    hpPct: 0.03888,
  })
  assert.deepEqual(p, before)
})

test('Farm filters and nine rolls support every main stat and one source at a time', () => {
  const p = demo(true)
  for (const slot of SLOTS)
    for (const main of MAINS[slot]) {
      const source = c.farms.find((f) => f.kind === (['sphere', 'rope'].includes(slot) ? 'planar' : 'cavern'))
      const rows = variants(p, { mode: 'piece', source: source.id, distribution: '6111', slot, main })
      assert.equal(rows.length, 2)
      for (const v of rows) {
        assert.equal(v.farm.id, source.id)
        const piece = v.m.relics.items.find((x) => x.slot === slot)
        assert.equal(piece.main, main)
        const [key, value] = Object.entries(piece.subStats)[0]
        assert.equal(value, subValue(key, 6, 6))
        validateProfile(substitute(p, 0, v.m), c)
      }
    }
})

test('Farming summary keeps the best sorted candidate per source and the baseline, even for time objectives', () => {
  const p = demo(true)
  p.battle.targetDamage = 5000
  const rows = variants(p, { mode: 'piece', slot: 'rope', main: 'energyRegen' })
  const ranking = rank(
    p,
    0,
    rows.map((v) => v.m),
  ).rows
  const best = bestBySource(rows, ranking)
  assert.equal(best.length, 16)
  assert.equal(best.filter((row) => row.index === -1).length, 1)
  for (const row of best) {
    if (row.index === -1) continue
    const group = rows[row.index].farm.id
    assert.deepEqual(
      row,
      ranking.find((x) => rows[x.index]?.farm.id === group),
    )
  }
  const chosen = best.find((x) => x.index !== -1)
  const restored = validateProfile(JSON.parse(JSON.stringify(substitute(p, 0, rows[chosen.index].m))), c)
  assert.equal(run(restored).total, chosen.total)
  const filtered = ranking.filter((x) => x.index !== chosen.index)
  assert.equal(bestBySource(rows, filtered).length, 16)
})
