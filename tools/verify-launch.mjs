// Check alternative input assumptions against the data available around
// the articles. Never infer an enemy ID, HP or a roll from a damage number.
import assert from 'node:assert/strict'
import { readTable } from './excel.mjs'
import { launch, shadowHP } from '../server/measurements.js'
import { observations } from '../server/references.js'
const base = 'https://raw.githubusercontent.com/imakokoda/StarRailData/' + launch + '/'
const [stages, monsters, templates, difficulty, elite, main, sub, heroes, cones, traces] = await Promise.all(
  [
    'StageConfig',
    'MonsterConfig',
    'MonsterTemplateConfig',
    'HardLevelGroup',
    'EliteGroup',
    'RelicMainAffixConfig',
    'RelicSubAffixConfig',
    'AvatarPromotionConfig',
    'EquipmentPromotionConfig',
    'AvatarSkillTreeConfig',
  ].map((id) => readTable(id, base)),
)
function near(a, b, epsilon = 1e-6) {
  assert.ok(Math.abs(a - b) < epsilon, a + ' vs ' + b)
}
const [dan, , seele, mc] = observations()
const m = monsters[8003030]
assert.deepEqual(m.StanceWeakList, ['Physical', 'Wind', 'Quantum'])
const t = templates[m.MonsterTemplateID]
assert.equal(t.StanceBase.Value, 300)
const matches = Object.values(stages).filter(
  (x) => x.Level === 50 && x.MonsterList.some((row) => Object.values(row).includes(m.MonsterID)),
)
assert.deepEqual(
  matches.map((s) => s.StageID),
  [1012033],
)
const [s] = matches
const hp =
  t.HPBase.Value *
  m.HPModifyRatio.Value *
  difficulty[s.HardLevelGroup][s.Level].HPRatio.Value *
  elite[s.EliteGroup].HPRatio.Value
near(hp, shadowHP)
const bleed = hp * 0.07 * 1.706 * (80 / 150)
near(mc.alternative.values[0], bleed)
near(mc.alternative.values[1], bleed * 0.9)
assert.equal(Math.floor(bleed), 2019)
console.log(
  '1.0.5 · возможный этап',
  s.StageID,
  '· HP',
  hp.toFixed(4),
  '· первый и второй тик',
  mc.alternative.values.join(' / '),
)

function roll(s, key, i) {
  const a = Object.values(sub[s]).find((x) => x.Property === key)
  return i === -1 ? 0 : a.BaseValue.Value + a.StepValue.Value * i
}
function stat(group, key, level = 12) {
  const a = Object.values(main[group]).find((x) => x.Property === key)
  return a.BaseValue.Value + a.LevelAdd.Value * level
}
// The white HP, ATK and DEF numbers in Nable's panel are independent
// of damage. Test both ascensions at 60 and every historical cone/level.
const fields = ['HP', 'Attack', 'Defence']
const possible = []
for (const asc of [4, 5]) {
  const ch = heroes[1102][asc]
  const base = fields.map((k) => ch[k + 'Base'].Value + 59 * ch[k + 'Add'].Value)
  for (const [id, group] of Object.entries(cones))
    for (const c of Object.values(group)) {
      for (let lvl = group[c.Promotion - 1]?.MaxLevel ?? 1; lvl <= c.MaxLevel; lvl++) {
        const panel = fields.map(
          (k, i) => base[i] + c['Base' + k].Value + (lvl - 1) * c['Base' + k + 'Add'].Value,
        )
        if (panel.every((v, i) => Math.floor(v) === [1388, 863, 607][i]))
          possible.push([asc, id, c.Promotion, lvl])
      }
    }
}
assert.deepEqual(possible, [[4, '24001', 4, 60]])
// Even allowing any combination of rolls across rarities, and any rope
// from +0 to the rarity cap, the displayed BE only admits one value.
// Work in millionths to absorb binary noise in archived coefficients.
const property = 'BreakDamageAddedRatioBase'
const micro = (x) => Math.round(1e6 * x)
const starts = new Set([0])
const rolls = new Set()
for (const rarity of [2, 3, 4, 5]) {
  for (let level = 0; level <= rarity * 3; level++) starts.add(micro(stat(10 * rarity + 6, property, level)))
  for (let tier = 0; tier <= 2; tier++) rolls.add(micro(roll(rarity, property, tier)))
}
assert.ok(Math.min(...rolls) > 0)
for (const v of starts) for (const step of rolls) if (v + step < 47000) starts.add(v + step)
const compatible = [...starts].filter((v) => v >= 46000 && v < 47000)
assert.deepEqual(compatible, [46656])
const be = compatible[0] / 1e6
near(be, roll(4, property, 1))
const baseBreak = (1640.3068 * (1 + be) * 80) / 150
for (const [i, mult] of [0.5 * 0.9, 0.6 * 4, 0.6 * 5 * 3].entries())
  near(seele.alternative.values[i], baseBreak * mult)
assert.deepEqual(seele.alternative.values.map(Math.floor), [412, 2197, 8240])
console.log(
  'Зеле · 60/60 + 24001 60/60 · совместимый эффект пробития',
  be * 100,
  '%',
  seele.alternative.values.map(Math.floor),
)

const hero = heroes[1002][3],
  cone = cones[20007][3]
const atk =
  hero.AttackBase.Value + 49 * hero.AttackAdd.Value + cone.BaseAttack.Value + 49 * cone.BaseAttackAdd.Value
const pct = 'AttackAddedRatio',
  flat = 'AttackDelta',
  cd = 'CriticalDamageBase',
  cr = 'CriticalChanceBase'
const rate = hero.CriticalChance.Value + stat(43, cr) + 3 * roll(4, cr, 2) + roll(4, cr, 0)
const crit = hero.CriticalDamage.Value + 2 * roll(4, cd, 0) + 4 * roll(4, cd, 1)
const wind = traces[1002201][1].StatusAddList[0].Value.Value + stat(35, 'WindAddedRatio', 9)
assert.deepEqual(
  [rate, crit, wind].map((x) => Math.floor(x * 1000)),
  [364, 769, 186],
)
const start = atk * (1 + stat(44, pct) + stat(46, pct)) + stat(42, flat)
// Explicit head, hands, body, feet, sphere, rope examples. A negative
// index means that substat is absent. All other rolls are non-ATK.
const examples = [
  [
    [0, -1],
    [-1, -1],
    [0, 0],
    [1, -1],
    [0, -1],
    [2, -1],
  ],
  [
    [0, -1],
    [-1, -1],
    [0, -1],
    [1, -1],
    [2, 1],
    [2, -1],
  ],
  [
    [0, -1],
    [-1, -1],
    [0, -1],
    [2, -1],
    [1, 1],
    [2, -1],
  ],
]
for (const [i, items] of examples.entries()) {
  const value = items.reduce((total, [a, p], slot) => {
    const rarity = slot === 4 ? 3 : 4
    return total + roll(rarity, flat, a) + atk * roll(rarity, pct, p)
  }, start)
  assert.equal(Math.floor(value), 1202)
  const damage = (value * 2.88 * (1 + wind) * (1 + crit) * 0.8 * 0.9 * 70) / 129
  near(damage, dan.alternative.values[i], 0.001)
  console.log('Дань Хэн · гипотеза', i + 1, '· АТК', value.toFixed(5), '· урон', damage.toFixed(5))
}
