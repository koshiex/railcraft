// Explicit light-cone event models. Keep base stats and unmodified passive
// effects in the original stat pipeline. Never mutate the caller's loadout
// or the shared character override.
// https://github.com/Mar-7th/StarRailRes/blob/master/index_new/en/light_cone_ranks.json
import { pickParams } from './effects.js'
import { erudition } from './cone-models/common.js'
import { survivalRules } from './cone-models/survival.js'
import { resourceRules } from './cone-models/resources.js'
import { statRules } from './cone-models/stats.js'
import { debuffRules } from './cone-models/debuffs.js'
import { attackRules } from './cone-models/attacks.js'
import { memoryRules } from './cone-models/memory.js'
import { elationRules } from './cone-models/elation.js'
import { eruditionRules } from './cone-models/erudition.js'

// Implemented by individual character overrides or their shared helper.
// Ownership is a routing fact, not a statement that all game effects apply.
const owners = {
  21000: ['1105', '1110'],
  21005: ['1109'],
  21034: erudition,
  21050: ['8007', '8008'],
  23006: ['1005'],
  23010: ['1204'],
  23012: ['1224'],
  23015: ['1213'],
  23016: ['1112'],
  23018: erudition,
  23020: ['1305'],
  23023: ['1304'],
  23024: ['1308'],
  23026: ['1309'],
  23027: ['1315'],
  23028: erudition,
  23029: ['1218'],
  23031: ['1220'],
  23032: ['1222'],
  23033: ['1317'],
  23034: ['1313'],
  23035: ['1225'],
  23036: ['1402'],
  23037: erudition,
  23038: ['1403'],
  23039: ['1404'],
  23040: ['1407'],
  23041: ['1405'],
  23043: ['1406'],
  23044: ['1408'],
  23045: ['1014', '1509'],
  23046: ['1015'],
  23048: ['1412'],
  23049: ['1413'],
  23050: ['1321'],
  23051: ['1414'],
  23052: ['1415'],
  23053: ['1501'],
  23054: ['1502', '8009', '8010'],
  23055: ['1503'],
  23056: ['1504'],
  23057: ['1506'],
  23058: ['1505'],
  23059: ['1507'],
  23060: ['1510'],
  23061: ['1508'],
  23062: ['1509', '1014'],
  23063: ['1512'],
  23064: ['1513'],
  23065: ['1511'],
}

// Rules list the generic effect indices to skip. Omitting skip replaces
// every native effect for that cone. An empty skip preserves them all.
// A live row is [stat, value, multiplier, afterStats?, team?] and is
// evaluated by the same stat pipeline as conditional relic bonuses.
const rules = {
  ...survivalRules,
  ...resourceRules,
  ...statRules,
  ...debuffRules,
  ...attackRules,
  ...memoryRules,
  ...elationRules,
  ...eruditionRules,
}
// For non-stacking entry effects we resolve conflicting ranks by keeping
// the largest value. Do this before battleStart, especially for instant
// Energy which cannot be deduplicated by a buff key after it has fired.
const uniqueEntry = new Set(['lc:20005:0', 'lc:21056:0', 'lc:23019:3'])
function selectEntryEffects(members) {
  const best = new Map()
  for (const m of members)
    for (const e of m.effects) {
      if (uniqueEntry.has(e.key) && (!best.has(e.key) || e.value > best.get(e.key).value)) best.set(e.key, e)
    }
  if (best.size)
    for (const m of members) m.effects = m.effects.filter((e) => !best.has(e.key) || best.get(e.key) === e)
}

// Repeat wave-only awards, without refreshing entry buffs. Both the
// signature hooks and the generic cone model use the same values here.
export function waveCone(api) {
  const { member: m, ctx } = api
  const effect = m.effects.find((e) => e.key === 'lc:23019:3')
  if (effect) api.addBuff(effect)
  const lc = m.member.lightcone
  if (!lc || m.ch.path !== 'Elation') return
  if (lc.id === '23054') api.gainEnergy(pickParams(ctx.data.lightcones[lc.id].params, lc.superimposition)[5])
  if (lc.id === '23064') api.gainSP(1)
}

export function configureCones(ctx) {
  selectEntryEffects(ctx.members)
  for (const m of ctx.members) {
    const equipped = m.member.lightcone
    const cone = ctx.data.lightcones[equipped?.id]
    const rule = rules[cone?.id]
    if (!rule?.live || cone.path !== m.ch.path || owners[cone.id]?.includes(String(m.charId))) continue
    const p = pickParams(cone.params, equipped.superimposition)
    for (const [stat, value, factor, afterStats = false, team = false] of rule.live(p, m)) {
      if (factor.perEnemy) m.targetGear = true
      ctx.scaling.push({
        key: 'cone:' + cone.id + ':' + stat,
        index: m.idx,
        stat,
        value,
        factor,
        afterStats,
        team,
      })
    }
  }
}

// No custom event override required. Combat tests exercise these rows
// through the native stat/effect, equipment or health pipeline.
const verified = new Set([
  20000, 20002, 20004, 20005, 20006, 20008, 20019, 21007, 21008, 21013, 21028, 21035, 21056, 21058, 21060,
  21062, 23001, 23004, 23008, 23017, 23019, 23025,
])
const notes = {
  23005: 'Дополнительная защита требует попадания. В режиме выбора по агро вес владельца повышен на 200%.',
  23030: 'Учтены критический урон и стаки бонус-атак. В режиме выбора по агро вес владельца повышен на 500%.',
  21031: 'Учтён шанс критического попадания. Снимаемые усиления врага не заданы.',
  21002:
    'Учтена защита владельца. В режиме урона до защиты сопротивление отряда берётся по самому сильному из таких конусов.',
  21009:
    'В режиме выбора по агро вес владельца повышен на 200%. Снижение урона применяется только при расчёте от удара до защиты.',
}

export function coneScope(lc, charId) {
  const id = lc.id
  const list = owners[id] ?? []
  const specific = list.length > 0 && (!charId || list.includes(String(charId)))
  const rule = rules[id]
  let support = lc.effects?.length ? 'auto' : 'base'
  let note =
    support === 'auto'
      ? 'Эффекты извлечены из описания. Условия могут быть упрощены.'
      : 'Только базовые характеристики.'
  if (notes[id]) {
    support = 'partial'
    note = notes[id]
  }
  const tested = 'Пассивная способность проверена расчётными тестами.'
  if (verified.has(Number(id))) {
    support = 'tested'
    note = tested
  }
  if (rule) {
    support = rule.note ? 'partial' : 'tested'
    note = rule.note ?? rule.detail ?? tested
  }
  if (specific) {
    support = 'owner'
    note = 'Для указанных героев есть отдельная модель пассива.'
  }
  return { support, owners: list, note }
}

export function prepareCone(data, ch, member, hooks = {}) {
  const lc = member.lightcone
  const cone = data.lightcones[lc?.id]
  const rule = rules[cone?.id]
  if (!rule || cone.path !== ch.path || owners[cone.id]?.includes(String(member.charId)))
    return { member, hooks }
  const p = pickParams(cone.params, lc.superimposition)
  const skip = rule.skip ?? cone.effects.map((_, i) => i)
  const keys = skip.map((i) => 'lc:' + cone.id + ':' + i)
  const equipped = { ...member, disabledEffects: [...(member.disabledEffects ?? []), ...keys] }
  const combined = { ...hooks }
  for (const [key, fn] of Object.entries(rule.events?.(p, cone) ?? {})) {
    const original = hooks[key]
    combined[key] = function (api, event) {
      if (key === 'onEnemyAttack' || key === 'onHpLoss') {
        fn(api, event)
        return original?.(api, event)
      }
      const result = original?.(api, event)
      // onHit can already have a custom damage amount, e.g. Windfall.
      return fn(api, event, result) ?? result
    }
  }
  return { member: equipped, hooks: combined }
}
