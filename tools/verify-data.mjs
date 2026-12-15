// Re-run the independent catalog audit without a running server.
// Optional first argument: a local copy of StarRailRes/index_new/en.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyPanels } from './verify-panels.mjs'
import { coneScale, heroScale, traceLevel } from '../shared/progression.js'
import novaflare from '../vendor/engine2/overrides/novaflare.json' with { type: 'json' }
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import { buildContext } from '../vendor/engine2/sim.js'
import minor from '../vendor/starrailres/minor.json' with { type: 'json' }

const revision = '03907e798b46f9eb109a1f882055cdf49ce3d374'
const url = 'https://raw.githubusercontent.com/Mar-7th/StarRailRes/' + revision + '/index_new/'
const folder = process.argv[2]
async function table(file) {
  if (folder) return JSON.parse(await readFile(join(folder, file + '.json'), 'utf8'))
  const locale = file === 'relic_sets' ? 'ru' : 'en'
  const r = await fetch(url + locale + '/' + file + '.json', { signal: AbortSignal.timeout(45000) })
  if (!r.ok) throw new Error(file + ': HTTP ' + r.status)
  return r.json()
}
const [characters, trees, promotions, cones, skills, ranks, sets, characterRanks] = await Promise.all(
  [
    'characters',
    'character_skill_trees',
    'character_promotions',
    'light_cone_promotions',
    'character_skills',
    'light_cone_ranks',
    'relic_sets',
    'character_ranks',
  ].map(table),
)
const checked = {}
let errors = 0
function check(section, at, actual, expected, tolerance = 1e-4) {
  checked[section] = (checked[section] ?? 0) + 1
  if (!Number.isFinite(expected) || !Number.isFinite(actual) || Math.abs(expected - actual) > tolerance) {
    if (errors < 15) console.error({ section, at, actual, expected })
    errors++
  }
}
const aliases = { critRate: 'crit_rate', critDmg: 'crit_dmg' }
function base(row, table, keys) {
  const values = table[row.id]?.values.at(-1)
  for (const key of keys) {
    const v = values?.[aliases[key] ?? key]
    check('level80', row.id + ' ' + key, row.base[key], v?.base + 79 * v?.step, 1e-3)
  }
}
function params(row, table, group) {
  const expected = table[row.id]?.params
  if (!expected) throw new Error('Missing ' + row.id)
  // An empty level list and a list of empty levels both mean no parameters.
  if (!row.params.flat().length && !expected.flat().length) return
  check('dimensions', row.id, row.params.length, expected.length, 0)
  row.params.forEach((level, i) => {
    check('dimensions', row.id + ' ' + i, level.length, expected[i]?.length, 0)
    // StarRailRes rounds these rows to four decimal places. verify:levels
    // additionally compares raw coefficients with the full precision extract.
    level.forEach((n, j) => check(group, [row.id, i + 1, j].join('/'), n, expected[i]?.[j], 0.0000500001))
  })
}
const traceKeys = {
  DefenceAddedRatio: 'defPct',
  StatusResistanceBase: 'effectRes',
  AttackAddedRatio: 'atkPct',
  StatusProbabilityBase: 'effectHitRate',
  HPAddedRatio: 'hpPct',
  CriticalChanceBase: 'critRate',
  CriticalDamageBase: 'critDmg',
  BreakDamageAddedRatioBase: 'breakEffect',
  SpeedDelta: 'spd',
  ElationDamageAddedRatioBase: 'elation',
}
function traces(ch) {
  const all = characters[ch.id].skill_trees
  const enhanced = all.filter((k) => k.startsWith('1' + ch.id) && k.length === 8)
  const regular = all.filter((k) => k.startsWith(ch.id) && k.length === 7)
  const expected = {}
  for (const key of enhanced.length ? enhanced : regular) {
    for (const { type, value } of trees[key].levels[0].properties) {
      const stat = traceKeys[type] ?? 'dmgBonus_' + type.split('Added')[0]
      const node = Number(key.slice(-3)) - 201
      check('minorUnlocks', key, traceLevel(node + 1), Math.max(1, trees[key].levels[0].level ?? 0), 0)
      const saved = minor[ch.id]?.[node]
      check('minorTraces', key + ' ' + stat, saved?.[0] === stat ? saved[1] : NaN, value, 1e-8)
      expected[stat] = (expected[stat] ?? 0) + value
    }
  }
  for (const key of new Set([...Object.keys(expected), ...Object.keys(ch.traceStats)]))
    check('traceTotals', ch.id + ' ' + key, ch.traceStats[key] ?? 0, expected[key] ?? 0)
}
function eidolonBonuses(ch) {
  // Basic, Skill, Ultimate and Talent have IDs 01..04 in both editions.
  // Related enhanced attacks can also be listed in level_up_skills.
  for (const rank of [3, 5]) {
    const row = ch.eidolons.find((e) => e.rank === rank)
    const data = characterRanks['1' + row.id] ?? characterRanks[row.id]
    const prefix = data.id.slice(0, -2)
    const ids = { basic: prefix + '01', skill: prefix + '02', ult: prefix + '03', talent: prefix + '04' }
    if (ch.path === 'Elation') ids.elation = prefix + '20'
    if (ch.path === 'Memory') {
      // Both Trailblazers use the same memosprite. Memosprite IDs
      // also start with 1 and must not be confused with Novaflare IDs.
      const memo = '1' + (ch.id === '8008' ? '8007' : ch.id)
      ids.memo = memo + '01'
      ids.memoTalent = memo + '03'
    }
    for (const [slot, id] of Object.entries(ids)) {
      const expected = data.level_up_skills.find((x) => x.id === id)
      check('eidolonBonuses', data.id + ' ' + slot, row.skillLevelUp?.[slot] ?? 0, expected?.num ?? 0, 0)
    }
  }
}
// Check the parameter arrays actually selected in battle. For example, the
// enhanced version of an Elation skill can have a separate skill ID.
function pathTraces(ch) {
  for (const [node, slot] of [
    [301, 'memo'],
    [302, 'memoTalent'],
    [420, 'elation'],
  ]) {
    const trace = trees[ch.id + node]
    if (!trace) continue
    for (let base = 1; base <= trace.levels.length; base++) {
      for (const eidolon of [0, 3, 5]) {
        const member = { charId: ch.id, eidolon, skillLevels: { [slot]: base } }
        const [m] = buildContext(
          DATA,
          { team: [member], enemy: {}, options: {}, battle: {} },
          OVERRIDES,
        ).members
        for (const { id } of trace.level_up_skills) {
          const bonus = [3, 5]
            .filter((r) => r <= eidolon)
            .reduce((sum, r) => {
              const row = characterRanks[ch.eidolons.find((e) => e.rank === r).id]
              return sum + (row.level_up_skills.find((v) => v.id === id)?.num ?? 0)
            }, 0)
          const actual =
            node !== 420
              ? m.ch.memory[Number(id.slice(-2))]
              : id === '150621'
                ? m.ch._demo
                : id === '151321'
                  ? m.ch.enhancedElation
                  : m.skills.elation.params
          // Select the row by independent tree and Eidolon IDs. Compare this
          // lookup to the actual combat row without intermediate rounding.
          const params = (node === 420 ? ch.skills : ch.memosprite.skills).find((s) => s.id === id).params
          const expected = params.length ? params[base + bonus - 1] : []
          const label = id + ' lv' + base + ' E' + eidolon
          check('pathTraceRows', label, actual?.length, expected.length, 0)
          expected.forEach((v, i) => check('pathTraceValues', label + ' #' + i, actual?.[i], v, 0))
        }
      }
    }
  }
}
for (const ch of Object.values(DATA.characters)) {
  base(ch, promotions, ['hp', 'atk', 'def', 'spd', 'critRate', 'critDmg'])
  check('baseAggro', ch.id, ch.base.aggro, promotions[ch.id].values[6].taunt.base, 0)
  for (let level = 70; level <= 80; level++) {
    for (const key of ['hp', 'atk', 'def']) {
      const v = promotions[ch.id].values[6][key]
      check(
        'heroLevels',
        ch.id + ' ' + level + ' ' + key,
        ch.base[key] * heroScale(level),
        v.base + v.step * (level - 1),
        1e-6,
      )
    }
  }
  traces(ch)
  eidolonBonuses(ch)
  pathTraces(ch)
  for (const skill of ch.memosprite?.skills ?? []) params(skill, skills, 'memoValues')
  for (const skill of ch.skills) params(skill, skills, 'listedSkillValues')
}
for (const [id, rows] of Object.entries(novaflare)) params({ id, params: rows }, skills, 'novaflareValues')
for (const cone of Object.values(DATA.lightcones)) {
  base(cone, cones, ['hp', 'atk', 'def'])
  const promotion = cones[cone.id]
  const caps = [20, 30, 40, 50, 60, 70, 80]
  for (const [tier, end] of caps.entries()) {
    for (let level = caps[tier - 1] ?? 1; level <= end; level++) {
      for (const key of ['hp', 'atk', 'def']) {
        const v = promotion.values[tier][key]
        check(
          'coneLevels',
          cone.id + ' ' + level + '/' + end + ' ' + key,
          cone.base[key] * coneScale({ level, ascension: tier }),
          v.base + (level - 1) * v.step,
          1e-6,
        )
      }
    }
  }
  params(cone, ranks, 'coneValues')
}
// Cross-check magnitudes in the published text. This is intentionally
// separate from the behavioral tests of event timing and stacking.
for (const [id, set] of Object.entries(DATA.relicSets)) {
  for (const [i, part] of [set.set2, set.set4].entries()) {
    if (!part) continue
    const description = sets[id].desc[i].replaceAll(',', '.')
    const magnitudes = Array.from(
      description.matchAll(/\d+(?:\.\d+)?%?/g),
      ([s]) => parseFloat(s) / (s.endsWith('%') ? 100 : 1),
    )
    for (const n of part.params)
      check(
        'relicMagnitudes',
        id + ' ' + part.rawDesc,
        Math.abs(n),
        magnitudes.find((v) => Math.abs(v - Math.abs(n)) < 1e-6),
      )
  }
}
const panels = verifyPanels({ trees, characters, promotions, cones, ranks, sets }, check)
console.log({ revision, release: DATA.release, checked, panels, errors })
if (errors) process.exitCode = 1
