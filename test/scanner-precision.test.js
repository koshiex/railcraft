import assert from 'node:assert/strict'
import test from 'node:test'
import * as scanner from '../shared/inventory.js'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { run } from '../server/model.js'
const speed = (value, level, more = {}) => ({
  slot: 'Head',
  set_id: '101',
  rarity: 5,
  level,
  mainstat: 'HP',
  substats: [
    { key: 'DEF', value: 16 },
    { key: 'HP_', value: 3.4 },
    { key: 'CRIT DMG_', value: 5.1 },
    { key: 'SPD', value },
  ],
  ...more,
})
const parse = (relics) => scanner.parseInventory({ relics }, catalog)
test('Only real rolls consistent with level and all lines are used for cropped speed readings', () => {
  for (const [read, level, lo, hi] of [
    [2, 0, 2, 2.6],
    [4, 3, 4, 4.9],
    [5, 3, 5.2, 5.2],
    [7, 6, 7.2, 7.8],
    [9, 9, 9.2, 9.8],
    [10, 9, 10.1, 10.4],
    [10, 12, 10, 10.9],
    [10, 15, 10, 10.9],
    [11, 12, 11.2, 11.8],
    [12, 12, 12.1, 12.7],
    [12, 15, 12, 12.9],
    [13, 12, 13, 13],
    [13, 15, 13, 13.8],
    [14, 15, 14.1, 14.7],
    [15, 15, 15, 15.6],
  ]) {
    const row = speed(read, level)
    const original = parse([row, { ...row, substats: row.substats.toReversed() }])
    for (const item of original.items) assert.equal(item.subStats.spd, lo)
    assert.equal(original.items.length, 2)
    const high = scanner.projectSpeed(original, 'high')
    for (const item of high.items) {
      assert.equal(item.subStats.spd, hi)
      scanner.validatePiece(item, scanner.setKinds(catalog))
    }
    assert.deepEqual(scanner.projectSpeed(high, 'low'), original)
    assert.equal(original.items[0].subStats.spd, lo)
    assert.equal(!!original.speedBounds, lo !== hi)
  }
  assert.equal(parse([speed(14, 12)]).items.length, 0)
})

const pieces = () =>
  ['Head', 'Hands', 'Body', 'Feet', 'Planar Sphere', 'Link Rope'].map((slot, i) =>
    speed(5, 15, {
      slot,
      set_id: String([101, 102, 103, 104, 309, 310][i]),
      mainstat: ['HP', 'ATK', 'CRIT Rate', 'SPD', 'ATK', 'ATK'][i],
      substats: [
        { key: 'DEF', value: 33 },
        { key: 'HP_', value: 6.9 },
        { key: 'Effect RES_', value: 6.9 },
        i < 2 ? { key: 'SPD', value: 5 } : { key: 'CRIT DMG_', value: 10.3 },
      ],
    }),
  )
test('Himeko • Nova with SPD feet and two displayed +5 SPD pieces acts twice in the first cycle', () => {
  const inv = parse(pieces())
  assert.equal(inv.items.length, 6)
  const p = structuredClone(presets[0].profile)
  p.enemy.attacks = 'off'
  const m = makeMember('1510')
  m.relics = { items: inv.items }
  m.lightcone = { id: '20006', level: 70, ascension: 6, superimposition: 1 }
  m.policy = { ...m.policy, mode: 'basicOnly', ultMode: 'off' }
  p.team = [m]
  p.options.techniques = false
  p.battle = { cycles: 1, startSP: 3, startEnergyPct: 0 }
  const r = run(p)
  assert.equal(r.panels[0].spd, 98 + 25.032 + 2 * 5.2)
  const times = r.timeline.filter((e) => e.action === 'A').map((e) => e.av)
  assert.deepEqual(times, [74.94, 149.89])
})
test('Lower and upper speed variants preserve one feasible roll count combination, even with an ambiguous flat stat', () => {
  // DEF 84 can be 4 high rolls or 5 low. With 2 other lines at 1 and a 2.6 SPD
  // maximum this item needs 5 rolls for DEF to reach +15, not 4.
  const item = speed(2, 15)
  item.substats[0].value = 84
  const low = parse([item])
  for (const inv of [low, scanner.projectSpeed(low, 'high')]) {
    assert.equal(inv.items[0].subStats.def, 84.675095)
  }
})

test('One +5 SPD reading on Robin Summeretto crosses Glamoth’s 135 bonus threshold', () => {
  const rows = pieces()
  rows[1].substats = structuredClone(rows[2].substats)
  rows[3].level = 12
  rows[4].set_id = rows[5].set_id = '311'
  const p = structuredClone(presets[0].profile)
  const m = makeMember('1512')
  m.relics = { items: parse(rows).items }
  m.lightcone = { id: '20022', level: 70, ascension: 6, superimposition: 1 }
  m.policy = { ...m.policy, mode: 'basicOnly', ultMode: 'off' }
  p.team = [m]
  p.options = { ...p.options, ignoreConditions: false, techniques: false }
  p.battle = { cycles: 1, startSP: 3, startEnergyPct: 0 }
  p.enemy = { ...p.enemy, mode: 'locked', count: 1 }
  const r = run(p)
  assert.equal(r.panels[0].spd, 135.032)
  assert.equal(r.timeline.find((e) => e.action === 'A').hits[0].factors.bonus, 1.12)
  // Lowering the feet by one level brings the bonus below its threshold.
  rows[3].level = 11
  rows[3].substats[0].value = 16
  m.relics = { items: parse(rows).items }
  const low = run(p)
  assert.equal(low.panels[0].spd, 133.632)
  assert.equal(low.timeline.find((e) => e.action === 'A').hits[0].factors.bonus, 1)
})

test('each ambiguous speed keeps its full legal rows, including the middle values of +4', () => {
  const rows = [speed(4, 3), speed(10, 9), speed(2, 0)]
  const inv = parse(rows)
  assert.deepEqual(
    inv.speedBounds.rows.map((r) => r.values.map((x) => x.spd)),
    [
      [4, 4.3, 4.6, 4.9],
      [10.1, 10.4],
      [2, 2.3, 2.6],
    ],
  )
  for (const { index, values } of inv.speedBounds.rows)
    for (const subStats of values)
      scanner.validatePiece({ ...inv.items[index], subStats }, scanner.setKinds(catalog))
  assert.equal(scanner.projectSpeed(inv, 'high').speedBounds.rows[0].values[1].spd, 4.3)
})
