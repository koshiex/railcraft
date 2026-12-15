// Auxiliary check against the pinned 4.7 game extract, separate from StarRailRes.
import { revision, table } from './excel.mjs'
import assert from 'node:assert/strict'
import { DATA } from '../vendor/engine2/index.js'
import { heroScale } from '../shared/progression.js'
import { breakBase, elationBase } from '../vendor/engine2/formula.js'
import nova from '../vendor/engine2/overrides/novaflare.json' with { type: 'json' }

const [main, collab, breaks, elation] = await Promise.all(
  ['AvatarPromotionConfig', 'AvatarPromotionConfigLD', 'AvatarBreakDamage', 'ElationBasicLevelDamage'].map(
    table,
  ),
)
const promotions = [...main, ...collab]
let bases = 0
for (const hero of Object.values(DATA.characters)) {
  const row = promotions.find((t) => t.Promotion === 6 && String(t.AvatarID) === hero.id)
  assert.equal(row?.MaxLevel, 80, hero.name)
  assert.equal(hero.base.aggro, row.BaseAggro.Value, hero.name)
  for (let level = 70; level <= 80; level++) {
    for (const [key, name] of Object.entries({ hp: 'HP', atk: 'Attack', def: 'Defence' })) {
      const expected = row[name + 'Base'].Value + (level - 1) * row[name + 'Add'].Value
      const actual = hero.base[key] * heroScale(level)
      assert.ok(
        Math.abs(expected - actual) < 0.0002,
        hero.id + ' ' + name + ' ' + level + ' ' + actual + ' vs ' + expected,
      )
      bases++
    }
  }
}
const deltas = []
for (let level = 1; level <= 80; level++) {
  const live = breaks.find((t) => t.Level === level).BreakBaseDamage.Value
  const base = breakBase(level)
  if (live !== base) deltas.push({ level, base, live })
  assert.equal(elationBase(level), elation.find((t) => t.Level === level).ElationBasicLevelDamage.Value)
}
assert.deepEqual(deltas, [{ level: 80, base: 3767.5533, live: 3767.5535 }])
// Full precision values, including decimals missing from the four-place
// StarRailRes dump. Allow the conversion error of 32-bit game floats.
const [skills, others, memos, cones] = await Promise.all(
  ['AvatarSkillConfig', 'AvatarSkillConfigLD', 'AvatarServantSkillConfig', 'EquipmentSkillConfig'].map(table),
)
const lookup = (rows) =>
  new Map(rows.map((t) => [t.SkillID + '-' + t.Level, t.ParamList.map((p) => p.Value)]))
const primary = lookup([...skills, ...others])
const chars = Object.values(DATA.characters)
const counts = {}
for (const [group, original, local] of [
  ['hero', primary, chars.flatMap((ch) => ch.skills)],
  ['memo', lookup(memos), chars.flatMap((ch) => ch.memosprite?.skills ?? [])],
  ['enhanced', primary, Object.entries(nova).map(([id, params]) => ({ id, params }))],
  ['cone', lookup(cones), Object.values(DATA.lightcones)],
]) {
  let count = 0
  for (const row of local) {
    row.params.forEach((values, i) => {
      if (!values.length) return
      const key = row.id + '-' + (i + 1)
      const actual = original.get(key)
      assert.equal(actual?.length, values.length, key)
      values.forEach((n, j) => {
        assert.ok(
          Math.abs(n - actual[j]) <= Math.max(1, Math.abs(n)) * 1e-7,
          key + ' #' + j + ' ' + n + ' vs ' + actual[j],
        )
        count++
      })
    })
  }
  counts[group] = count
}
console.log({ revision, bases, elation: 80, breaks: 80, breakDeltas: deltas, parameters: counts })
