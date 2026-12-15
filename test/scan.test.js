import test from 'node:test'
import assert from 'node:assert/strict'
import { SLOTS, combinations, subValue } from '../shared/inventory.js'
import { catalog, presets } from '../server/catalog.js'
import { rank, run } from '../server/model.js'
import { scanCandidates, defaults, meets } from '../web/scan.ts'
import { coneVariants } from '../web/loadouts.ts'

const items = SLOTS.flatMap((slot, i) =>
  (i < 4 ? ['102', '102', '114', '108'] : ['309', '310', '311']).map((setId, j) => ({
    id: slot + '-' + j,
    slot,
    setId,
    owner: null,
    locked: false,
    level: 15,
    quality: (j + 1) * (i + 2),
  })),
)
const score = (piece) => piece.quality
const all = SLOTS.reduce(
  (rows, slot) => rows.flatMap((row) => items.filter((x) => x.slot === slot).map((x) => [...row, x])),
  [[]],
)
const totalScore = (row) => row.reduce((n, p) => n + score(p), 0)
const key = (row) => row.map((p) => p.id).join(',')
for (const sets of [
  { 102: 4 },
  { 102: 2 },
  { 102: 2, 114: 2 },
  { 108: 2, 114: 2, 309: 2 },
  { 102: 2, 310: 2 },
  { 309: 2 },
  { 104: 2 },
  { 114: 4, 311: 2 },
]) {
  test('mandatory bonuses precede top-K for ' + JSON.stringify(sets), () => {
    const brute = all.filter((row) =>
      Object.entries(sets).every(([id, n]) => row.filter((x) => x.setId === id).length >= n),
    )
    const valid = new Set(brute.map(key))
    const scores = brute.map(totalScore).sort((a, b) => b - a)
    for (const limit of [1, 12, 64, 1024]) {
      const r = combinations(items, { score, sets, limit })
      assert.equal(r.total, brute.length)
      assert.equal(r.truncated, brute.length > limit)
      assert.ok(r.variants.every((v) => valid.has(key(v))))
      assert.equal(new Set(r.variants.map(key)).size, r.variants.length)
      assert.deepEqual(r.variants.map(totalScore), scores.slice(0, limit))
    }
  })
}
test('set bonuses remain attainable even with a trillion initially possible builds and just one budgeted candidate', () => {
  const many = SLOTS.flatMap((slot, i) =>
    Array.from({ length: 100 }, (_, j) => ({
      id: slot + j,
      slot,
      owner: null,
      locked: false,
      level: 15,
      quality: j,
      setId: i < 4 ? (j < 5 ? '102' : '114') : j < 10 ? '309' : '310',
    })),
  )
  const r = combinations(many, { score, sets: { 102: 4, 309: 2 }, limit: 1 })
  assert.equal(r.total, 5 ** 4 * 10 ** 2)
  assert.deepEqual(r.variants[0].map(score), [4, 4, 4, 4, 9, 9])
})
test('joint search respects locked slots, sets, scarce light cones, level and panel thresholds', () => {
  const p = structuredClone(presets[0].profile)
  const m = p.team[0]
  const choices = catalog.lightcones.filter((l) => l.path === 'Rogue' && l.id !== m.lightcone.id)
  const extras = coneVariants(
    catalog,
    p,
    0,
    { source: 'inventory', rank: 1, rarity: 0 },
    choices
      .slice(0, 3)
      .map((l, i) => ({ id: l.id, superimposition: 2, owner: i === 1 ? '1202' : null, locked: i === 2 })),
  )
  const pieces = SLOTS.flatMap((slot, i) =>
    [0, 1].map((j) => ({
      slot,
      main: [
        'hp',
        'atk',
        j ? 'critRate' : 'critDmg',
        j ? 'spd' : 'atkPct',
        'dmgBonus_Quantum',
        'energyRegen',
      ][i],
      setId: ['102', '102', '114', '114', '309', '309'][i],
      owner: j ? null : m.charId,
      locked: !j,
      id: slot + j,
      rarity: 5,
      level: 15,
      subStats: Object.fromEntries(
        ['def', 'effectHitRate', 'breakEffect', 'effectRes'].map((s) => [s, subValue(s, 2, 1)]),
      ),
    })),
  )
  const options = {
    ...defaults,
    caves: ['102', '114'],
    planar: '309',
    mains: { feet: ['spd'], body: ['critRate', 'atkPct'] },
    pinned: ['rope', 'sphere', 'head'],
    limit: 32,
  }
  const scan = scanCandidates(catalog, p, 0, pieces, options, extras)
  assert.equal(scan.total, 2)
  assert.equal(scan.variants.length, 4)
  assert.equal(scan.cones, 2)
  const overflow = scanCandidates(catalog, p, 0, pieces, options, Array(1024).fill(extras[0]))
  assert.equal(overflow.total, 2)
  assert.equal(overflow.cones, 1025)
  assert.equal(overflow.truncated, true)
  assert.equal(overflow.variants.length, 0)
  assert.ok(scan.variants.every((v) => v.m.relics.items[5].id === 'rope0'))
  assert.ok(scan.variants.every((v) => v.m.relics.items[3].main === 'spd'))
  const r = rank(
    p,
    0,
    scan.variants.map((v) => v.m),
  )
  const winner = r.rows.find((x) => x.index !== -1)
  const report = run({ ...p, team: p.team.with(0, scan.variants[winner.index].m) })
  assert.equal(winner.total, report.total)
  assert.equal(winner.critRate, report.panels[0].critRate)
  assert.equal(winner.breakEffect, report.panels[0].breakEffect)
  assert.equal(meets(winner, { speed: winner.speed + 0.1 }), false)
  assert.equal(meets(winner, winner.precise), true)
  // This build rounds one stat up. Only actual, unrounded values qualify.
  assert.equal(meets(winner, { critRate: winner.critRate, breakEffect: winner.breakEffect }), false)
  assert.equal(scanCandidates(catalog, p, 0, pieces, { ...options, caves: ['102', '102'] }, extras).total, 0)
  const many = Array.from({ length: 25 }, (_, i) => ({ ...extras[0], label: 'Проверка ' + i }))
  const lots = scanCandidates(catalog, p, 0, pieces, { ...defaults, limit: 1024 }, many)
  assert.equal(lots.total, 64)
  assert.equal(lots.truncated, true)
  assert.equal(lots.variants.length, 39 * 26)
})
