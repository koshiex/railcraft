import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MAINS,
  SLOTS,
  combinations,
  equipped,
  mainValue,
  parseInventory,
  validateItems,
} from '../shared/inventory.js'
import { DATA, computeStats, defaultMember, simulate } from '../vendor/engine2/index.js'
import { computeStatsWith } from '../vendor/engine2/stats.js'
import { collectEffects } from '../vendor/engine2/effects.js'

// Synthetic Kel-Z export using the schema documented at github.com/kel-z/HSR-Scanner.
const catalog = {
  characters: Object.values(DATA.characters),
  relics: Object.values(DATA.relicSets),
  lightcones: Object.values(DATA.lightcones),
}
function scanner() {
  const relics = [
    ['102', 'Head', 'HP'],
    ['102', 'Hands', 'ATK'],
    ['114', 'Body', 'CRIT Rate'],
    ['114', 'Feet', 'SPD'],
    ['309', 'Planar Sphere', 'Lightning DMG Boost'],
    ['309', 'Link Rope', 'Energy Regeneration Rate'],
  ].map(([set_id, slot, mainstat], i) => ({
    set_id,
    slot,
    rarity: 5,
    level: 15,
    mainstat,
    substats: [
      { key: 'DEF', value: 33 },
      { key: 'ATK_', value: 8.6 },
      { key: 'CRIT DMG_', value: 11 },
      { key: 'Effect RES_', value: 6.9 },
    ],
    location: '1202',
    lock: true,
    discard: false,
    _uid: 'relic_' + (i + 1),
  }))
  return {
    source: 'HSR-Scanner',
    version: 4,
    metadata: { uid: 123456789 },
    relics,
    light_cones: [
      { id: '20000', level: 80, superimposition: 2, location: '1102', lock: true },
      { id: '20000', level: 1, superimposition: 4, location: '', lock: false },
    ],
    characters: [
      {
        id: '1202',
        level: 80,
        eidolon: 4,
        skills: { basic: 1, skill: 10, ult: 8, talent: 2 },
        traces: { stat_10: false },
      },
      { id: '1101', level: 70, eidolon: 0, skills: { basic: 1, skill: 5, ult: 5, talent: 4 } },
    ],
  }
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' vs ' + expected)
const inventory = () => parseInventory(scanner(), catalog).items
test('Kel-Z import distinguishes flat, % and elemental stats, recovers rolls and avoids account data', () => {
  const json = JSON.stringify(scanner())
  const parsed = parseInventory('\ufeff' + json, catalog)
  assert.equal(parsed.skipped, 0)
  assert.equal(parsed.items.length, 6)
  assert.deepEqual(
    parsed.items.map((item) => item.slot),
    SLOTS,
  )
  assert.deepEqual(
    parsed.items.map((item) => item.main),
    ['hp', 'atk', 'critRate', 'spd', 'dmgBonus_Thunder', 'energyRegen'],
  )
  assert.ok(parsed.items.every((item) => item.owner === '1202' && item.locked))
  assert.equal(parsed.items[0].id, 'relic_1')
  close(parsed.items[0].subStats.atkPct, 0.0864)
  close(parsed.items[0].subStats.critDmg, 0.11016)
  close(parsed.items[0].subStats.effectRes, 0.06912)
  close(parsed.items[0].subStats.def, 33.870038)
  assert.deepEqual(parsed.cones, [
    { id: '20000', superimposition: 2, owner: '1102', locked: true },
    { id: '20000', superimposition: 4, level: 1, ascension: 0, owner: null, locked: false },
  ])
  assert.deepEqual(parsed.characters, [
    { charId: '1202', eidolon: 4, skillLevels: scanner().characters[0].skills, inactiveTraces: [10] },
  ])
  assert.ok(parsed.warnings.some((w) => /след/i.test(w)))
  assert.ok(!JSON.stringify(parsed).includes('123456789'))
  assert.equal(validateItems(parsed.items, catalog), true)
})
test('unrevealed rolls are excluded, OCR speed is conservative, no-id fallback matches English set names', () => {
  const result = parseInventory(
    {
      relics: [
        {
          slot: 'Body',
          name: 'Musketeer of Wild Wheat',
          mainstat: 'ATK',
          rarity: 5,
          level: 0,
          substats: [
            { key: 'SPD', value: 2 },
            { key: 'ATK', value: 16 },
            { key: 'HP_', value: 4.3 },
          ],
          preview_substats: [{ key: 'DEF_', value: 4.3 }],
          location: '',
        },
      ],
    },
    catalog,
  )
  const [item] = result.items
  assert.equal(item.main, 'atkPct')
  assert.equal(item.owner, null)
  assert.equal(item.setId, '102')
  assert.equal(item.subStats.spd, 2)
  close(item.subStats.atk, 16.935019)
  assert.equal(item.subStats.defPct, undefined)
  assert.ok(result.warnings.some((w) => /скорост/i.test(w)))
})
test('main affix values follow level, slot and game tables', () => {
  close(mainValue('hp', 0), 112.896)
  close(mainValue('atk', 15), 352.8)
  close(mainValue('spd', 0), 4.032)
  close(mainValue('spd', 12), 20.832)
  close(mainValue('energyRegen', 9), 0.129078)
  assert.equal(Object.keys(MAINS).length, 6)
  for (const main of Object.values(MAINS).flat()) assert.ok(mainValue(main, 15) > mainValue(main, 0))
  assert.throws(() => mainValue('unknown', 15))
  assert.throws(() => mainValue('spd', 16))
})
test('bad JSON, other formats, unknown revisions and excessive inventories report an error', () => {
  for (const input of [
    '{',
    '123',
    null,
    {},
    [],
    { relics: {} },
    { source: 'unrelated', relics: [] },
    { version: 999, relics: [] },
    { relics: new Array(10001) },
  ])
    assert.throws(() => parseInventory(input, catalog))
})
test('unusable relics are counted, reported and cannot replace usable pieces', () => {
  const [head] = scanner().relics
  const bad = [
    { level: 16 },
    { level: -1 },
    { level: 3.5 },
    { rarity: 4 },
    { mainstat: 'ATK' },
    { set_id: '309' },
    { set_id: '999' },
    { slot: 'Belt' },
    { location: 'abc' },
    { discard: true },
    { lock: 'no' },
    { substats: [] },
    { substats: head.substats.slice(1) },
    { substats: [...head.substats, { key: 'HP_', value: 4.3 }] },
    ...['HP', 'DEF', '__proto__', 'foo', 'SPD', 'HP_'].map((key) => ({
      substats: [...head.substats.slice(0, 3), { key, value: 99 }],
    })),
    ...[NaN, Infinity, 0, -3, '4.3', 0.043, 99].map((value) => ({
      substats: [...head.substats.slice(0, 3), { key: 'Effect Hit Rate_', value }],
    })),
    { substats: [...head.substats.slice(0, 2), { key: 'SPD', value: 2 }, { key: 'CRIT Rate_', value: 2.5 }] },
  ].map((patch, i) => ({ ...head, location: '', _uid: 'bad_' + i, ...patch }))
  const parsed = parseInventory({ relics: [head, ...bad, null, head] }, catalog)
  assert.equal(parsed.items.length, 1)
  assert.equal(parsed.skipped, bad.length + 2)
  assert.ok(parsed.warnings.length > 0)
  assert.equal(parsed.items[0].id, head._uid)
})
test('per-loadout validation rejects duplicates, wrong kind, impossible substats and crossed slots', () => {
  const items = inventory()
  assert.throws(() => validateItems(items.slice(1), catalog))
  for (const patch of [
    { id: items[1].id },
    { setId: '309' },
    { setId: '999' },
    { slot: 'hands' },
    { main: 'spd' },
    { level: 2 },
    { rarity: 4 },
    { owner: 'bad' },
    { locked: 'no' },
    { subStats: { ...items[0].subStats, critDmg: 3 } },
    { subStats: { ...items[0].subStats, critDmg: Infinity } },
    { subStats: { ...items[0].subStats, illegal: 0.1 } },
    { subStats: { ...items[0].subStats, critDmg: -0.1 } },
  ])
    assert.throws(() => validateItems([{ ...items[0], ...patch }, ...items.slice(1)], catalog))
})
test('equipped, locked and other-owner filters preserve input and report missing slots', () => {
  const own = inventory()
  const others = [
    { ...own[0], owner: null, id: 'free', locked: false },
    { ...own[0], owner: null, id: 'locked' },
    { ...own[0], owner: '1101', id: 'other', locked: false },
  ]
  const items = Object.freeze([...others, ...own.toReversed()])
  assert.deepEqual(equipped(items, '1202'), own)
  assert.equal(combinations(items, { charId: '1202' }).total, 2)
  assert.equal(combinations(items, { charId: '1202', includeEquipped: true }).total, 3)
  assert.equal(combinations(items, { charId: '1202', includeLocked: true }).total, 3)
  assert.equal(combinations(items, { charId: '1202', includeLocked: true, includeEquipped: true }).total, 4)
  const none = combinations(items, { charId: '1202', filter: (item) => item.slot !== 'feet' })
  assert.equal(none.bySlot.feet, 0)
  assert.equal(none.total, 0)
  assert.deepEqual(none.variants, [])
  assert.equal(none.truncated, false)
  assert.throws(() => combinations(items, { limit: 0 }))
  assert.throws(() => combinations(items, { limit: 1025 }))
  assert.throws(() => combinations(items, { charId: '1202', score: () => NaN }))
})
test('bounded score shortlist matches exhaustive scoring on a small inventory, never expands a large product', () => {
  const many = (n) =>
    inventory().flatMap((item) =>
      Array.from({ length: n }, (_, i) => ({ ...item, id: item.id + '_' + i, locked: false, owner: null })),
    )
  const score = (item) => Number(item.id.split('_').at(-1)) ** 2 * SLOTS.indexOf(item.slot)
  const sum = (items) => items.reduce((s, item) => s + score(item), 0)
  const small = many(3)
  const all = SLOTS.reduce(
    (rows, slot) => rows.flatMap((row) => small.filter((i) => i.slot === slot).map((i) => [...row, i])),
    [[]],
  )
  const shortlist = combinations(small, { limit: 20, score })
  assert.deepEqual(
    shortlist.variants.map(sum),
    all
      .map(sum)
      .sort((a, b) => b - a)
      .slice(0, 20),
  )
  assert.equal(new Set(shortlist.variants.map((v) => v.map((i) => i.id).join('/'))).size, 20)
  const big = combinations(many(100), { limit: 16, score })
  assert.equal(big.total, 1e12)
  assert.equal(big.variants.length, 16)
  assert.equal(big.truncated, true)
})
test('mixed 2+2 and planar sets apply once, exact main and secondary stats replace abstract defaults', () => {
  const items = inventory()
  const member = { charId: '1202', relics: { items } }
  const data = {
    ...DATA,
    characters: { 1202: { base: { atk: 100, hp: 200, def: 100, spd: 100 }, element: 'Thunder' } },
  }
  const stats = computeStatsWith(data, member)
  close(stats.hp, 200 + 705.6)
  close(stats.atk, 100 * (1 + 0.12 + 6 * 0.0864) + 352.8)
  close(stats.def, 100 + 6 * 33.870038)
  close(stats.spd, 100 * 1.06 + 25.032)
  close(stats.critRate, 0.05 + 0.324 + 0.08)
  close(stats.critDmg, 0.5 + 6 * 0.11016)
  close(stats.elementDmg, 0.388803)
  close(stats.energyRegen, 0.194394)
  const keys = collectEffects(data, member).list.map((e) => e.key)
  assert.deepEqual(
    keys.filter((k) => k.startsWith('relic:102:')),
    ['relic:102:set2:0'],
  )
  assert.deepEqual(
    keys.filter((k) => k.startsWith('relic:114:')),
    ['relic:114:set2:0'],
  )
  const uniform = {
    ...member,
    relics: { items: items.map((item, i) => (i < 4 ? { ...item, setId: '102' } : item)) },
  }
  const uniformKeys = collectEffects(data, uniform).list.map((e) => e.key)
  assert.deepEqual(
    uniformKeys.filter((k) => k.startsWith('relic:102:')),
    ['relic:102:set2:0', 'relic:102:set4:0', 'relic:102:set4:1'],
  )
  assert.equal(uniformKeys.filter((k) => k.startsWith('relic:114:')).length, 0)
})
test('equipped item stats propagate into actual combat, including partial levels', () => {
  const items = inventory()
  const member = {
    ...defaultMember('1202'),
    relics: { items },
    policy: { mode: 'basicOnly', ultMode: 'asap' },
  }
  const changed = structuredClone(member)
  changed.relics.items[3].level = 12
  const stats = computeStats(member)
  const before = simulate({ team: [member], battle: { cycles: 1 } })
  const after = simulate({ team: [changed], battle: { cycles: 1 } })
  close(before.finalStats[0].spd, stats.spd)
  close(before.finalStats[0].spd - after.finalStats[0].spd, 4.2)
  assert.ok(before.timeline.find((e) => e.charId).av < after.timeline.find((e) => e.charId).av)
})

test('conflicting equipment ownership does not silently select the first item', () => {
  const source = scanner()
  source.relics.push({ ...source.relics[0], _uid: 'relic_7', set_id: '108' })
  source.light_cones.push({ ...source.light_cones[0], id: '24001' })
  const { items, cones, skipped, warnings } = parseInventory(source, catalog)
  assert.equal(equipped(items, '1202').length, 5)
  assert.equal(skipped, 2)
  assert.equal(cones.length, 3)
  assert.ok(cones.every((c) => c.owner === null))
  assert.ok(warnings.some((w) => /несколько конусов/i.test(w)))
})

test('an initial item with three lines cannot already have a second roll', () => {
  const [head] = scanner().relics
  const data = parseInventory(
    {
      relics: [
        {
          ...head,
          level: 0,
          substats: [
            { key: 'DEF', value: 33 },
            { key: 'SPD', value: 2 },
            { key: 'CRIT Rate_', value: 3.2 },
          ],
        },
      ],
    },
    catalog,
  )
  assert.equal(data.items.length, 0)
  assert.equal(data.skipped, 1)
})

test('set counting handles unmatched relics, 3+1, split planar and manual 2+2', () => {
  const sets = ['102', '102', '102', '114', '301', '302']
  const data = { ...DATA, characters: { 1202: {} } }
  const items = inventory().map((it, i) => ({ ...it, setId: sets[i] }))
  const effectKeys = (relics) => collectEffects(data, { charId: '1202', relics }).list.map((e) => e.key)
  assert.deepEqual(effectKeys({ items }), ['relic:102:set2:0'])
  assert.deepEqual(effectKeys({ set2: '102', set2b: '114' }), ['relic:102:set2:0', 'relic:114:set2:0'])
  assert.deepEqual(effectKeys({ set2: '102', set2b: '102' }), ['relic:102:set2:0'])
})
test('an off-Path cone keeps its real owner and only valid models are considered', () => {
  const source = scanner()
  source.light_cones = [
    { name: 'Arrows', location: '1202', level: 80, superimposition: 4 },
    { id: '20000', location: 'unreadable', level: 80, superimposition: 2 },
    { id: '99999', location: '', level: 80, superimposition: 1 },
  ]
  source.characters[0].traces = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [i, true]))
  source.characters[0].skills.elation = 5
  source.characters.push({ ...source.characters[0] }, { ...source.characters[0], id: '1101', skills: {} })
  const { cones, characters, warnings } = parseInventory(source, catalog)
  assert.deepEqual(cones, [{ id: '20000', superimposition: 4, owner: '1202', locked: false }])
  assert.equal(characters.length, 1)
  assert.ok(warnings.some((w) => /пут/i.test(w)))
  assert.ok(warnings.some((w) => /след/i.test(w)))
})
