// Generate numeric Battle Records rows independently from the pinned 4.7
// tables. This checks the projection, not the live website or authentication.
// Optional first argument: local directory with the eight ExcelOutput JSONs.
import assert from 'node:assert/strict'
import { catalog } from '../server/catalog.js'
import { parseHoYoLab } from '../shared/hoyolab.js'
import { hasNovaflare } from '../shared/progression.js'
import { revision, table } from './excel.mjs'
const [subRows, mainRows, pieces, tree, otherTree, ranks, otherRanks, enhanced] = await Promise.all(
  [
    'RelicSubAffixConfig',
    'RelicMainAffixConfig',
    'RelicConfig',
    'AvatarSkillTreeConfig',
    'AvatarSkillTreeConfigLD',
    'AvatarRankConfig',
    'AvatarRankConfigLD',
    'AvatarConfigEnhanced',
  ].map(table),
)
const subs = subRows.filter((x) => x.GroupID === 5)
const mains = mainRows.filter((x) => x.GroupID >= 51 && x.GroupID <= 56)
const templates = pieces.filter((x) => x.Mode === 'BASIC' && x.Rarity === 'CombatPowerRelicRarity5')
assert.equal(templates.length, 196)
assert.equal(subs.length, 12)
assert.equal(mains.length, 28)
const t = {
  HPDelta: [27, 'hp'],
  AttackDelta: [29, 'atk'],
  DefenceDelta: [31, 'def'],
  HPAddedRatio: [32, 'hpPct'],
  AttackAddedRatio: [33, 'atkPct'],
  DefenceAddedRatio: [34, 'defPct'],
  SpeedDelta: [51, 'spd'],
  CriticalChanceBase: [52, 'critRate'],
  CriticalDamageBase: [53, 'critDmg'],
  SPRatioBase: [54, 'energyRegen'],
  HealRatioBase: [55, 'outgoingHeal'],
  StatusProbabilityBase: [56, 'effectHitRate'],
  StatusResistanceBase: [57, 'effectRes'],
  BreakDamageAddedRatioBase: [59, 'breakEffect'],
}
for (const [i, e] of ['Physical', 'Fire', 'Ice', 'Thunder', 'Wind', 'Quantum', 'Imaginary'].entries()) {
  t[e + 'AddedRatio'] = [12 + i * 2, 'dmgBonus_' + e]
}
const shown = (prop, x) =>
  prop.endsWith('Delta') ? String(Math.floor(x)) : String(Math.floor(x * 1000 + 1e-7) / 10) + '%'
const f = (x, n, q) => Math.round((x.BaseValue.Value * n + q * x.StepValue.Value) * 1e6) / 1e6
const values = (x, n) => Array.from({ length: 2 * n + 1 }, (_, q) => f(x, n, q))
const failures = []
let samples = 0,
  speedSamples = 0,
  mismatched = 0
const stats = new Set(),
  seenIds = new Set()
function sample(piece, main, level, initial, variant, rotate) {
  const upgrades = Math.floor(level / 3),
    total = initial + upgrades
  const n = Math.min(total, 4)
  const expected = t[main.Property]
  const value = shown(
    main.Property,
    Math.round((main.BaseValue.Value + main.LevelAdd.Value * level) * 1e6) / 1e6,
  )
  const remaining = subs.filter((x) => x.Property !== main.Property)
  const properties = []
  for (let i = 0; i < n; i++) {
    const def = remaining[(i + rotate) % remaining.length]
    const times = i === 0 ? total - n + 1 : 1
    const x = f(def, times, (variant + i) % (2 * times + 1))
    const [property_type, key] = t[def.Property]
    stats.add(property_type)
    properties.push({
      key,
      lo: Math.min(...values(def, times).filter((a) => shown(def.Property, a) === shown(def.Property, x))),
      hi: Math.max(...values(def, times).filter((a) => shown(def.Property, a) === shown(def.Property, x))),
      record: { value: shown(def.Property, x), property_type, times },
    })
  }
  const row = {
    id: piece.ID,
    pos: piece.MainAffixGroup - 50,
    level,
    rarity: 5,
    main_property: { property_type: expected[0], value, times: 0 },
    properties: properties.map((p) => p.record),
  }
  const av = { id: 1001, level: 80, rank: 0, skills: [], relics: [], ornaments: [] }
  av[row.pos > 4 ? 'ornaments' : 'relics'].push(row)
  seenIds.add(piece.ID)
  stats.add(expected[0])
  const result = parseHoYoLab({ data: { avatar_list: [av] }, retcode: 0 }, catalog)
  const item = result.items[0]
  samples++
  const mism = (msg) => {
    mismatched++
    if (failures.length < 7) failures.push({ row, msg, dropped: result.dropped, item })
  }
  if (!item) return mism('missing')
  if (item.main !== expected[1] || item.level !== level || Number(item.setId) !== piece.SetID)
    return mism('main, set or lvl')
  for (const p of properties) {
    if (p.key === 'spd') speedSamples++
    if (
      item.subStats[p.key] === undefined ||
      item.subStats[p.key] < p.lo - 1e-6 ||
      item.subStats[p.key] > p.hi + 1e-6
    )
      return mism(p.key + ' low ' + p.lo)
    if (
      p.key === 'spd' &&
      (item.subStats.spd !== p.lo || (result.speedBounds?.rows?.[0]?.high?.spd ?? item.subStats.spd) !== p.hi)
    )
      return mism('spd high ' + p.hi)
  }
}
for (const piece of templates) {
  const matching = mains.filter((x) => x.GroupID === piece.MainAffixGroup)
  sample(piece, matching.at(-1), 15, 4, 7, 6)
}
for (const main of mains) {
  const piece = templates.find((x) => x.MainAffixGroup === main.GroupID)
  for (let level = 0; level <= 15; level++)
    for (const initial of [3, 4]) {
      for (let rotate = 0; rotate < subs.length; rotate++) {
        const m = initial + Math.floor(level / 3)
        const max = m - Math.min(4, m) + 1
        for (let q = 0; q <= 2 * max; q++) sample(piece, main, level, initial, q, rotate)
      }
    }
}

assert.equal(stats.size, 21)
assert.equal(seenIds.size, templates.length)
assert.equal(mismatched, 0, JSON.stringify(failures))
const keys = { 1: 'basic', 2: 'skill', 3: 'ult', 4: 'talent', 301: 'memo', 302: 'memoTalent', 420: 'elation' }
const points = [...tree, ...otherTree].filter((p) => p.Level === 1)
const byRank = new Map([...ranks, ...otherRanks].map((row) => [row.RankID, row.SkillAddLevelList]))
let cards = 0,
  trees = 0
for (const hero of catalog.characters) {
  const id = Number(hero.id)
  const improved = enhanced.some((h) => h.AvatarID === id)
  assert.equal(hasNovaflare(id), improved, hero.name)
  for (const prefix of improved ? [id, 10000 + id] : [id]) {
    const nodes = points.filter((p) => Math.floor(p.PointID / 1000) === prefix)
    const leveled = nodes.filter((p) => keys[p.PointID % 1000])
    assert.ok(leveled.length >= 4, hero.name)
    const expected = Object.fromEntries(leveled.map((p) => [keys[p.PointID % 1000], p.MaxLevel]))
    trees++
    const bonuses = {}
    for (let rank = 0; rank <= 6; rank++) {
      const extra = byRank.get(prefix * 100 + rank)
      const avatar = {
        id,
        level: 80,
        rank,
        skills: [],
        servant_detail: { servant_skills: [] },
        relics: [],
        ornaments: [],
      }
      for (const p of nodes) {
        const n = p.PointID % 1000
        const key = keys[n]
        const increment = key && extra?.[p.LevelUpSkillID[0]]
        if (increment) (bonuses[rank] ??= {})[key] = increment
        const level = key ? p.MaxLevel + Object.values(bonuses).reduce((sum, b) => sum + (b[key] ?? 0), 0) : 1
        const target = n === 301 || n === 302 ? avatar.servant_detail.servant_skills : avatar.skills
        target.unshift({ point_id: String(p.PointID), level, is_activated: true })
      }
      const parsed = parseHoYoLab({ avatar_list: [avatar] }, catalog)
      const label = prefix + ' E' + rank
      assert.equal(parsed.characters[0]?.eidolon, rank, label)
      assert.deepEqual(parsed.characters[0].skillLevels, expected, label)
      cards++
    }
    assert.deepEqual(bonuses, hero.levelBonuses, hero.name)
  }
}
assert.equal(trees, catalog.characters.length + enhanced.length)
console.log(
  JSON.stringify(
    {
      revision,
      samples,
      speedSamples,
      codes: stats.size,
      templates: seenIds.size,
      mainTypes: mains.length,
      heroes: catalog.characters.length,
      trees,
      cards,
      mismatched,
    },
    null,
    2,
  ),
)
