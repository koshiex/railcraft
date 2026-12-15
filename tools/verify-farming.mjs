// Public release data, frozen to 4.7. Only selected names and IDs are stored.
// Optional argument: directory containing these nine JSON files.
import { revision, table } from './excel.mjs'
import assert from 'node:assert/strict'
import farms from '../server/farms.json' with { type: 'json' }
import { MAINS, SLOTS, SUB_STATS, mainValue, subValue } from '../shared/inventory.js'

const [cocoons, mapping, planars, display, sets, main, sub] = await Promise.all(
  [
    'CocoonConfig',
    'MappingInfo',
    'RogueTournCocoonConfig',
    'RogueTournMiscDisplay',
    'RelicSetConfig',
    'RelicMainAffixConfig',
    'RelicSubAffixConfig',
  ].map(table),
)
const labels = {}
for (const file of ['TextMapRU_0', 'TextMapRU_1']) {
  const text = await table(file)
  for (const x of [...mapping, ...display]) {
    const key = x.Name?.Hash ?? x.DisplayContent?.Hash
    if (key && text[key]) labels[key] = text[key]
  }
}
const wanted = new Map(sets.map((s) => [s.DisplayItemID, String(s.SetID)]))
function checkSource({ ID, StaminaCost }, kind, name, items) {
  const f = farms.find((row) => row.id === String(ID))
  const ids = items.map((x) => wanted.get(x.ItemID)).filter(Boolean)
  assert.deepEqual(f, { id: String(ID), name, kind, power: StaminaCost, sets: ids })
}
const caves = cocoons.filter((t) => t.FarmType === 'RELIC' && t.WorldLevel === 6)
for (const row of caves) {
  const m = mapping.find((x) => x.ID === row.MappingInfoID && x.WorldLevel === row.WorldLevel)
  checkSource(row, 'cavern', labels[m.Name.Hash].replace(/^Пещера коррозии: /, ''), m.DisplayItemList)
}
const ornaments = planars.filter((t) => t.Difficulty === 5)
for (const row of ornaments) {
  const d = display.find((x) => x.DisplayID === row.DisplayID)
  checkSource(row, 'planar', labels[d.DisplayContent.Hash], row.DisplayItemList)
}
assert.equal(farms.length, caves.length + ornaments.length)
assert.deepEqual(farms.flatMap((x) => x.sets).sort(), [...wanted.values()].sort())
const keys = {
  HPDelta: 'hp',
  AttackDelta: 'atk',
  DefenceDelta: 'def',
  HPAddedRatio: 'hpPct',
  AttackAddedRatio: 'atkPct',
  DefenceAddedRatio: 'defPct',
  CriticalChanceBase: 'critRate',
  CriticalDamageBase: 'critDmg',
  HealRatioBase: 'outgoingHeal',
  StatusProbabilityBase: 'effectHitRate',
  SpeedDelta: 'spd',
  BreakDamageAddedRatioBase: 'breakEffect',
  SPRatioBase: 'energyRegen',
  StatusResistanceBase: 'effectRes',
}
let mainChecks = 0,
  subChecks = 0
for (const [i, slot] of SLOTS.entries()) {
  const rows = main.filter((x) => x.GroupID === 51 + i)
  assert.equal(rows.length, MAINS[slot].length)
  for (const x of rows) {
    const name = keys[x.Property] ?? 'dmgBonus_' + x.Property.replace('AddedRatio', '')
    assert.ok(MAINS[slot].includes(name), slot + ' ' + name)
    for (let level = 0; level <= 15; level++) {
      assert.ok(Math.abs(mainValue(name, level) - x.BaseValue.Value - level * x.LevelAdd.Value) < 1e-6)
      mainChecks++
    }
  }
}
const fields = sub.filter((x) => x.GroupID === 5)
// Independently check the examples used to bound the effect of hidden
// decimals in damage screenshots. No lower-rarity inventory import implied.
const sphere = main.find((x) => x.GroupID === 35 && x.Property === 'WindAddedRatio')
assert.ok(Math.abs(sphere.BaseValue.Value + 9 * sphere.LevelAdd.Value - 0.154901009) < 1e-7)
const crit = sub.find((x) => x.GroupID === 4 && x.Property === 'CriticalDamageBase')
assert.ok(Math.abs(6 * crit.BaseValue.Value + 4 * crit.StepValue.Value - 0.269568) < 1e-7)
assert.deepEqual(fields.map((x) => keys[x.Property]).sort(), [...SUB_STATS].sort())
for (const x of fields) {
  for (let count = 1; count <= 6; count++)
    for (let step = 0; step <= count * x.StepNum; step++) {
      assert.ok(
        Math.abs(
          subValue(keys[x.Property], count, step) - x.BaseValue.Value * count - step * x.StepValue.Value,
        ) < 1e-6,
      )
      subChecks++
    }
}
console.log({
  revision,
  caverns: caves.length,
  planars: ornaments.length,
  sets: sets.length,
  mainChecks,
  subChecks,
})
