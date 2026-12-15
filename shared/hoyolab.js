import { parseInventory, projectSpeed } from './inventory.js'
import { integer, setKinds } from './affixes.js'
import { affinity } from './affinitive.js'
import { caps, coneGrowth, finalAscension, hasNovaflare, specialTraces, traceCap } from './progression.js'
import { hoyoSnapshot } from './hoyolab/snapshot.js'
import { readHoyoRelic } from './hoyo-relics.js'

/** @typedef {{id:string, level:number|null, rank:number|null, pieces:number, ready:boolean, issues:string[], confirmHero:boolean,coneCaps?:number[], confirmRanks:boolean,confirmEx:boolean}} Card */
/** @typedef {{snapshot:ReturnType<typeof hoyoSnapshot>, cards:Card[]}} HoyoImport */
const point = { basic: 1, skill: 2, ult: 3, talent: 4, memo: 301, memoTalent: 302, elation: 420 }
function readTraces(row, hero, issues, choices) {
  const nodes = new Map()
  for (const p of [...row.skills, ...row.servant_detail.servant_skills]) {
    if (!p.point_id) continue
    const prefix = Math.floor(p.point_id / 1000)
    if (prefix !== row.id && !(prefix === 10000 + row.id && hasNovaflare(row.id))) continue
    const id = p.point_id % 1000
    const level = p.is_activated === false ? 0 : p.level
    nodes.set(id, nodes.has(id) && nodes.get(id) !== level ? null : level)
  }
  const keys = ['basic', 'skill', 'ult', 'talent', ...Object.keys(specialTraces(hero.path))]
  // The engine adds E3/E5 according to the hero. Distinguish a sheet
  // reporting boosted levels from a base-level export using the skill caps.
  const bonuses = Object.entries(hero.levelBonuses ?? {}).filter(([e]) => Number(e) <= row.rank)
  const bonus = (key) => bonuses.reduce((n, [, row]) => n + (row[key] ?? 0), 0)
  const aboveCap = keys.some((k) => nodes.get(point[k]) > traceCap(k))
  choices.confirmRanks =
    !aboveCap &&
    keys.some((key) => bonus(key)) &&
    keys.every((key) => !bonus(key) || nodes.get(point[key]) > bonus(key))
  const boosted = aboveCap || (choices.confirmRanks && row.adjustments?.ranks === 1)
  const skills = {}
  for (const key of keys) {
    const raw = nodes.get(point[key])
    const add = boosted ? bonus(key) : 0
    if (!integer(raw, 1 + add, traceCap(key) + add)) {
      if (['memo', 'memoTalent', 'elation'].includes(key) && raw === undefined) {
        issues.add('Не указаны особые навыки. Проверьте максимальные уровни')
        continue
      }
      issues.add('Нет корректных уровней навыков')
      return
    }
    skills[key] = raw - add
  }
  if (boosted) issues.add('Бонус эйдолонов вычтен из уровней навыков')
  else if (choices.confirmRanks) issues.add('Уровни навыков приняты за базовые')
  const traces = {}
  for (let i = 1; i <= 10; i++) {
    const v = nodes.get(200 + i)
    if (!integer(v, 0, 1)) issues.add('Неизвестные малые следы считаются открытыми с доступного уровня')
    else traces['stat_' + i] = v === 1
  }
  for (let i = 1; i <= 3; i++) {
    const open = nodes.get(100 + i) === 1
    if (!open) issues.add('В расчёте три крупных следа считаются открытыми')
    traces['ability_' + i] = open
  }
  return {
    skills,
    traces,
    ...(hero.path === 'Memory' && { memosprite: { skill: skills.memo, talent: skills.memoTalent } }),
  }
}
function extraRank(row, issues, choices) {
  const ex = affinity(row.id)
  if (!ex) return
  const rank = row.ex_ranks?.find((r) => r.id === ex.id)
  if (rank?.is_unlocked == null) {
    choices.confirmEx = true
    if (row.adjustments?.ex != null) return row.adjustments.ex ? [ex.id] : []
    issues.add('Статус EX неизвестен. Эффект отключён')
    return
  }
  return rank.is_unlocked ? [ex.id] : []
}
function readUnit(row, hero, issues, choices) {
  choices.confirmHero = row.level === 70 && row.promotion == null
  const ascension = choices.confirmHero ? row.adjustments?.hero : row.promotion
  if (!finalAscension(row.level, ascension)) {
    issues.add(
      choices.confirmHero
        ? 'Подтвердите последнее возвышение на уровне 70'
        : 'Нужен уровень 70–80 после последнего возвышения',
    )
    return
  }
  if (!integer(row.rank, 0, 6)) {
    issues.add('Неизвестное число эйдолонов')
    return
  }
  const tree = readTraces(row, hero, issues, choices)
  if (!tree) return
  return {
    id: row.id,
    level: row.level,
    ascension,
    eidolon: row.rank,
    affinitive_eidolons: extraRank(row, issues, choices),
    ...tree,
  }
}
function readCone(row, owner, catalog, issues, choices) {
  const cone = row.equip
  if (!cone) return
  const id = String(cone.id)
  if (!catalog.lightcones.some((c) => c.id === id) || !integer(cone.rank, 1, 5)) {
    issues.add('Неизвестный конус или наложение')
    return
  }
  const i = caps.indexOf(cone.level)
  if (i >= 0 && i < caps.length - 1 && cone.promotion == null) choices.coneCaps = [i, i + 1]
  const ascension = choices.coneCaps ? row.adjustments?.cone : cone.promotion
  if (!coneGrowth(cone.level, ascension)) {
    issues.add('Проверьте уровень и возвышение конуса')
    return
  }
  return { id, level: cone.level, ascension, superimposition: cone.rank, location: owner }
}

/** @param {unknown} input
 * @param {Parameters<typeof parseInventory>[1]} catalog
 * @returns {ReturnType<typeof parseInventory>} */
export function parseHoYoLab(input, catalog) {
  const snapshot = hoyoSnapshot(input)
  const sets = setKinds(catalog)
  const roster = new Map(catalog.characters.map((c) => [c.id, c]))
  const seen = new Set(),
    duplicates = new Set()
  for (const row of snapshot.avatar_list) {
    if (seen.has(row.id)) duplicates.add(row.id)
    seen.add(row.id)
  }
  const items = [],
    characters = [],
    cones = [],
    cards = [],
    bounds = []
  const dropped = new Map()
  let total = 0
  for (const row of snapshot.avatar_list) {
    const id = row.id ? String(row.id) : ''
    const hero = roster.get(id)
    const issues = new Set()
    const choices = { confirmHero: false, confirmRanks: false, confirmEx: false }
    const pieces = [...row.relics, ...row.ornaments]
    total += pieces.length
    const start = items.length
    let unit
    if (!hero) issues.add('Нет этой формы в каталоге')
    else if (duplicates.has(row.id)) issues.add('Повтор карточки. Обе копии исключены')
    else {
      const cone = readCone(row, id, catalog, issues, choices)
      const candidate = readUnit(row, hero, issues, choices)
      // A genuinely empty slot is valid. An unreadable equipped cone
      // must never replace a current build with a lower-stat one.
      unit = row.equip && !cone ? undefined : candidate
      if (unit) characters.push(unit)
      if (cone) cones.push(cone)
      const slots = new Map()
      for (const p of pieces) slots.set(p.pos, (slots.get(p.pos) ?? 0) + 1)
      for (const p of pieces) {
        try {
          if (slots.get(p.pos) > 1) throw new Error('Повтор слота')
          const { item, high, values } = readHoyoRelic(p, id, sets)
          if (item.subStats.spd !== high.spd)
            bounds.push({ index: items.length, low: { ...item.subStats }, high, values })
          items.push(item)
        } catch (e) {
          issues.add(e.message)
        }
      }
      if (items.length - start < 6) issues.add('Неполный комплект')
    }
    for (const reason of issues) dropped.set(reason, (dropped.get(reason) ?? 0) + 1)
    cards.push({
      ...choices,
      id,
      level: row.level,
      rank: row.rank,
      pieces: items.length - start,
      ready: !!unit && items.length - start === 6,
      issues: [...issues],
    })
  }
  const parsed = parseInventory({ relics: [], characters, light_cones: cones }, catalog)
  if (bounds.length)
    parsed.warnings.unshift(
      'У скорости есть несколько допустимых значений. Количество таких реликвий — ' + bounds.length + '.',
    )
  return {
    ...parsed,
    origin: 'hoyolab',
    hoyo: { cards, snapshot },
    items,
    skipped: total - items.length,
    dropped: Object.fromEntries(dropped),
    ...(bounds.length ? { speedBounds: { model: 'low', rows: bounds } } : {}),
  }
}

/** @param {ReturnType<typeof parseInventory>} inventory
 * @param {Parameters<typeof parseInventory>[1]} catalog
 * @param {number} index
 * @param {'hero'|'cone'|'ranks'|'ex'} key
 * @param {number|null} value */
export function adjustHoYoLab(inventory, catalog, index, key, value) {
  if (!inventory.hoyo) return inventory
  const snapshot = inventory.hoyo.snapshot
  const avatar_list = snapshot.avatar_list.slice()
  const row = avatar_list[index]
  if (!row) return inventory
  avatar_list[index] = { ...row, adjustments: { ...row.adjustments, [key]: value } }
  const parsed = parseHoYoLab({ ...snapshot, avatar_list }, catalog)
  return projectSpeed(parsed, inventory.speedBounds?.model ?? 'low')
}

// Neither the roster order nor the order of a character's rolls and
// trace nodes identifies changes. Compare only normalized card fields.
function byId(snapshot) {
  const key = (row) => row.point_id ?? row.pos ?? row.property_type ?? row.id
  const sort = (_, value) => (Array.isArray(value) ? value.toSorted((a, b) => key(a) - key(b)) : value)
  return new Map(snapshot.avatar_list.map((row) => [row.id, JSON.stringify(row, sort)]))
}
/** @param {HoyoImport['snapshot']} previous @param {HoyoImport['snapshot']} current */
export function rosterChanges(previous, current) {
  const before = byId(previous),
    after = byId(current)
  const shared = [...after.keys()].filter((id) => before.has(id))
  return {
    added: after.size - shared.length,
    updated: shared.filter((id) => before.get(id) !== after.get(id)).length,
    gone: before.size - shared.length,
  }
}
