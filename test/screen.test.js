import assert from 'node:assert/strict'
import test from 'node:test'
import { SLOTS, subValue } from '../shared/inventory.js'
import { catalog, presets } from '../server/catalog.js'
import { bases, rank } from '../server/model.js'
import { projectSheet, meets } from '../web/sheets.ts'
import { screen, screenedVariants } from '../web/screen.ts'
import { defaults, scanCandidates } from '../web/scan.ts'
import { coneVariants } from '../web/loadouts.ts'
const base = presets.find((q) => q.name.includes('Обмен снаряжением')).profile
const p = { ...base, team: [base.team[0]] }
const m = p.team[0]
const path = catalog.characters.find((h) => h.id === m.charId).path
const valid = [
  m.coneSource,
  ...catalog.lightcones
    .filter((x) => x.path === path && x.id !== m.lightcone.id)
    .slice(0, 2)
    .map((x) => ({ id: x.id, superimposition: 5, owner: null, locked: false })),
]
const extras = coneVariants(catalog, p, 0, { source: 'inventory', rank: 1, rarity: 0 }, valid)
function items(n) {
  return m.relics.items.flatMap((x, i) => [
    x,
    ...Array.from({ length: n }, (_, j) => ({
      ...x,
      id: 'b' + i + '_' + j,
      owner: null,
      locked: false,
      setId: (['sphere', 'rope'].includes(x.slot) ? ['309', '301', '306'] : ['124', '114', '102'])[j % 3],
      main: x.slot === 'feet' ? 'atkPct' : x.slot === 'body' ? 'critDmg' : x.main,
      subStats: {
        def: subValue('def', 2, 0),
        spd: subValue('spd', j % 2 ? 3 : 1, 1),
        critRate: subValue('critRate', j % 2 ? 1 : 3, 1),
        effectHitRate: subValue('effectHitRate', 2, 0),
      },
    })),
  ])
}
const make = (pieces, opt = {}, options = extras) =>
  scanCandidates(catalog, p, 0, pieces, { ...defaults, limit: 16, cones: true, ...opt }, options, valid)
const prep = (scan, minimum, maximum = {}, budget) =>
  screen(
    scan.pool,
    bases(
      p,
      0,
      scan.choices.map((x) => x.m.lightcone),
    ),
    { minimum, maximum },
    budget,
  )
const key = (v) => v.m.relics.items.map((x) => x.id).join('/') + '#' + v.m.lightcone.id
test('pre-combat speed floor can find gear entirely below the old shortlist, keeping the right replay index', () => {
  const pieces = items(2)
  const scan = make(pieces)
  const sheet = bases(
    p,
    0,
    scan.choices.map((x) => x.m.lightcone),
  )
  const all = make(pieces, { limit: 1024 }, [])
  const speed = (v) => projectSheet(sheet.seeds[0], sheet.sets, v.m.relics.items).speed
  const goal = Math.max(...all.variants.map(speed)) - 0.1
  assert.ok(make(pieces, {}, []).variants.every((v) => speed(v) < goal))
  const passed = prep(scan, { speed: goal })
  const list = screenedVariants(scan, passed)
  assert.ok(list.length > 0)
  assert.ok(list.length <= 16 * scan.cones)
  assert.ok(list.every((v) => speed(v) >= goal))
  const result = rank(
    p,
    0,
    list.map((v) => v.m),
  )
  for (const row of result.rows)
    if (row.index >= 0) {
      assert.ok(meets(row, { speed: goal }))
      assert.equal(Math.abs(speed(list[row.index]) - row.precise.speed) < 1e-9, true)
    }
})
test('small pools agree with independent exhaustive enumeration including current outfit and spare cones', () => {
  for (const opt of [
    {},
    { caves: ['124', '114'] },
    { caves: ['114', '114'] },
    { planar: '309' },
    { quality: 'equipped', pinned: ['hands'] },
  ]) {
    const s = make(items(2), opt)
    const b = bases(
      p,
      0,
      s.choices.map((x) => x.m.lightcone),
    )
    const lo = { critRate: 0.17, speed: 92 },
      hi = { hp: 5000, speed: 195 }
    const expected = new Map()
    function visit(items, score) {
      if (items.length < 6) {
        for (const x of s.pool.slots[items.length]) visit([...items, x.item], score + x.score)
        return
      }
      for (const [id, n] of Object.entries(s.pool.required))
        if (items.filter((x) => x.setId === id).length < n) return
      for (const [i, seed] of b.seeds.entries()) {
        if (!i && items.every((x) => m.relics.items.some((y) => y.id === x.id))) continue
        if (meets(projectSheet(seed, b.sets, items), lo, hi))
          expected.set(items.map((x) => x.id).join('/') + '#' + s.choices[i].m.lightcone.id, score)
      }
    }
    visit([], 0)
    const r = screen(s.pool, b, { minimum: lo, maximum: hi })
    const list = screenedVariants(s, r)
    const scores = [...new Map([...expected].map(([k, v]) => [k.split('#')[0], v])).values()]
      .sort((a, b) => b - a)
      .slice(0, 16)
    assert.equal(r.incomplete, false)
    assert.equal(r.passed, expected.size)
    assert.equal(new Set(list.map(key)).size, list.length)
    assert.deepEqual(
      r.rows.map((x) => x.score.toFixed(8)),
      scores.map((x) => x.toFixed(8)),
    )
    for (const v of list) assert.ok(expected.has(key(v)))
  }
})
test('impossible goals, bounded searches and proof of the best weighted shortlist on a large space', () => {
  const s = make(items(50), {}, [])
  const impossible = prep(s, { speed: 499 })
  assert.equal(impossible.incomplete, false)
  assert.equal(impossible.checked, 0)
  assert.equal(impossible.rows.length, 0)
  const capped = prep(s, { speed: 1 }, {}, 4)
  assert.equal(capped.incomplete, true)
  const best = prep(s, { speed: 1 })
  assert.equal(best.incomplete, false)
  assert.equal(best.rows.length, 16)
  assert.equal(best.byScore, true)
  assert.ok(best.checked < 500000)
  assert.ok(best.rows.every((v) => v.items.map((x) => x.slot).join() === SLOTS.join()))
})
test('each qualifying pair is unique, and a cone-specific HP cap can exclude the current copy', () => {
  const s = make(m.relics.items)
  const b = bases(
    p,
    0,
    s.choices.map((x) => x.m.lightcone),
  )
  const hp = b.seeds.map((seed) => projectSheet(seed, b.sets, m.relics.items).hp)
  const cap = Math.min(...hp.slice(1))
  const r = prep(s, {}, { hp: cap })
  assert.equal(r.checked, hp.length - 1)
  assert.deepEqual(
    r.rows[0].cones,
    hp.map((v, i) => (i && v <= cap ? i : -1)).filter((i) => i > 0),
  )
  assert.ok(screenedVariants(s, r).every((v) => v.m.lightcone.id !== m.lightcone.id))
})

test('pruning by several bounds preserves the exhaustive top 16 with a speed penalty or partial set', () => {
  const s = make(items(5))
  const b = bases(
    p,
    0,
    s.choices.map((x) => x.m.lightcone),
  )
  const bounds = { minimum: { speed: 135, critRate: 0.35 }, maximum: { speed: 168, hp: 5200 } }
  // Enumerate this space independently of the search tree and optimistic bounds.
  const all = []
  const picks = []
  function visit(d, score) {
    if (d === s.pool.slots.length) {
      const cones = b.seeds.flatMap((seed, i) => {
        if (!i && picks.every((x) => s.pool.current.has(x.id))) return []
        return meets(projectSheet(seed, b.sets, picks), bounds.minimum, bounds.maximum) ? [i] : []
      })
      if (cones.length) all.push({ score, cones, key: picks.map((x) => x.id).join('/') })
      return
    }
    for (const option of s.pool.slots[d]) {
      picks.push(option.item)
      visit(d + 1, score + option.score)
      picks.pop()
    }
  }
  visit(0, 0)
  assert.ok(all.length > 16)
  const expected = all.sort((a, b) => b.score - a.score).slice(0, 16)
  const r = screen(s.pool, b, bounds)
  assert.equal(r.incomplete, false)
  assert.ok(r.byScore)
  assert.deepEqual(
    r.rows.map((x) => x.score.toFixed(8)),
    expected.map((x) => x.score.toFixed(8)),
  )
  for (const row of r.rows)
    assert.deepEqual(row.cones, all.find((x) => x.key === row.items.map((y) => y.id).join('/')).cones)
})

test('a strict speed goal in a very large pool can require the lowest-ranked item in every slot', () => {
  const s = make(items(60), {}, [])
  const b = bases(
    p,
    0,
    s.choices.map((x) => x.m.lightcone),
  )
  for (const bucket of s.pool.slots)
    for (const [j, row] of bucket.entries()) {
      row.item = {
        ...row.item,
        setId: bucket[0].item.slot === 'sphere' || bucket[0].item.slot === 'rope' ? '309' : '102',
        subStats: { spd: j >= bucket.length - 2 ? 8 : 2 },
      }
      row.score = j >= bucket.length - 2 ? 0 : 50
    }
  const speed = projectSheet(
    b.seeds[0],
    b.sets,
    s.pool.slots.map((rows) => rows.at(-1).item),
  ).speed
  const out = screen(s.pool, b, { minimum: { speed: speed - 0.01 }, maximum: {} })
  assert.equal(out.incomplete, false)
  assert.equal(out.rows.length, 16)
  assert.ok(out.visits < 100000)
})

test('only passing cones consume the 1024 simulation budget, and all cones of each retained outfit fit', () => {
  const copies = Array.from({ length: 79 }, (_, i) => ({ ...extras[i % extras.length], label: 'extra' + i }))
  const s = make(items(2), { limit: 32 }, copies)
  assert.equal(s.variants.length, 12 * 80)
  const b = bases(
    p,
    0,
    s.choices.map((x) => x.m.lightcone),
  )
  const tuned = {
    ...b,
    seeds: b.seeds.map((seed, i) => (i ? { ...seed, values: { ...seed.values, speed: 1000 } } : seed)),
  }
  const filtered = screen(s.pool, tuned, { minimum: {}, maximum: { speed: 499 } })
  assert.equal(screenedVariants(s, filtered).length, 32)
  const unfiltered = screen(s.pool, b, { minimum: { speed: 0 }, maximum: {} })
  const v = screenedVariants(s, unfiltered)
  assert.ok(v.length <= 1024 && v.length > 945)
})
