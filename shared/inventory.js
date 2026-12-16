// Kel-Z HSR Scanner (English, v4), https://github.com/kel-z/HSR-Scanner#output
// Only normalized records leave the parser. In particular, do not return metadata.uid.
import { coneGrowth, finalAscension, inactiveAt, specialTraces } from './progression.js'

import { scanRank } from './affinitive.js'
import { parseFribbels, isFribbels } from './fribbels.js'
import {
  elements,
  integer,
  legalValues,
  requireValid,
  rolls,
  setKinds,
  SLOTS,
  subKeys,
  SUB_STATS,
  validatePiece,
} from './affixes.js'
export {
  integer,
  lineCounts,
  mainValue,
  MAINS,
  requireValid,
  rollTotals,
  setKinds,
  SLOTS,
  subValue,
  SUB_STATS,
  validateItems,
  validatePiece,
} from './affixes.js'
/** @typedef {import('./affixes.js').Slot} Slot */
/** @typedef {import('./affixes.js').Item} Item */
/** @typedef {import('./affixes.js').InventoryCatalog} InventoryCatalog */
/** @typedef {{ charId:string, level?:number, eidolon:number, affinitive?:boolean, skillLevels:{basic:number,skill:number,ult:number,talent:number,elation?:number,memo?:number,memoTalent?:number},inactiveTraces?:number[] }} ScannedCharacter */
/** @typedef {{ id:string, superimposition:number, level?:number,ascension?:number, owner:string|null, locked:boolean, ambiguous?:boolean,copyId?:string }} ScannedCone */

const slots = {
  Head: 'head',
  Hands: 'hands',
  Body: 'body',
  Feet: 'feet',
  'Planar Sphere': 'sphere',
  'Link Rope': 'rope',
}
const mainKeys = {
  HP: 'hpPct',
  ATK: 'atkPct',
  DEF: 'defPct',
  SPD: 'spd',
  'CRIT Rate': 'critRate',
  'CRIT DMG': 'critDmg',
  'Effect Hit Rate': 'effectHitRate',
  'Break Effect': 'breakEffect',
  'Energy Regeneration Rate': 'energyRegen',
  'Outgoing Healing Boost': 'outgoingHeal',
  ...Object.fromEntries(
    elements.map((e) => [(e === 'Thunder' ? 'Lightning' : e) + ' DMG Boost', 'dmgBonus_' + e]),
  ),
}

const fold = (value) => String(value).trim().toLowerCase().replaceAll('’', "'")
function catalogId(entries, id, name) {
  if (id !== null && id !== undefined && id !== '') return String(id)
  if (typeof name !== 'string' || !name.trim()) return ''
  const folded = fold(name)
  const matches = entries.filter((e) => fold(e.nameEn ?? '') === folded || fold(e.name ?? '') === folded)
  return matches.length === 1 ? matches[0].id : ''
}
function ownership(row) {
  const owner = row.location == null || row.location === '' ? null : String(row.location)
  const locked = row.lock ?? false
  requireValid(owner === null || /^\d{4}$/.test(owner), 'Неизвестный владелец')
  requireValid(typeof locked === 'boolean', 'Некорректная блокировка')
  return { owner, locked }
}
function readPiece(row, index, catalog, sets) {
  requireValid(row && row.rarity === 5, 'Поддерживаются реликвии 5★')
  requireValid(row.discard === undefined || row.discard === false, 'Отмечено на разбор')
  const slot = slots[row.slot]
  let main = mainKeys[row.mainstat]
  if (slot === 'head' && row.mainstat === 'HP') main = 'hp'
  if (slot === 'hands' && row.mainstat === 'ATK') main = 'atk'
  requireValid(Array.isArray(row.substats) && row.substats.length <= 4, 'Ошибка списка доп. характеристик')
  requireValid(integer(row.level, 0, 15), 'Уровень вне диапазона 0–15')
  const lines = new Map()
  for (const line of row.substats) {
    const key = subKeys[line?.key]
    const roll = SUB_STATS.includes(key) && rolls[key].display.get(line.value)
    requireValid(roll && !lines.has(key), 'Неизвестное значение или повтор доп. характеристики')
    lines.set(key, roll.options)
  }
  const { low: subStats, high, values } = legalValues(row.level, [...lines])
  const item = {
    id: row._uid ?? 'relic_' + (index + 1),
    slot,
    rarity: row.rarity,
    level: row.level,
    setId: catalogId(catalog.relics, row.set_id, row.name),
    main,
    subStats,
    ...ownership(row),
  }
  validatePiece(item, sets)
  return { item, high, values }
}

/** @typedef {{model:'low'|'high',rows:{index:number,low:Record<string,number>,high:Record<string,number>,values:Record<string,number>[]}[]}} SpeedBounds */
/** @param {ReturnType<typeof parseInventory>} inventory @param {'low'|'high'} model
 * @returns {ReturnType<typeof parseInventory>} */
export function projectSpeed(inventory, model) {
  const bounds = inventory.speedBounds
  if (!bounds || model === bounds.model) return inventory
  const items = inventory.items.slice()
  for (const row of bounds.rows) items[row.index] = { ...items[row.index], subStats: { ...row[model] } }
  return { ...inventory, items, speedBounds: { ...bounds, model } }
}

/** @param {unknown} input @param {InventoryCatalog} catalog
 * @returns {{ items: Item[], characters: ScannedCharacter[], cones: ScannedCone[], skipped:number, warnings:string[],speedBounds?:SpeedBounds,origin?:"fribbels"|"hoyolab"|"enka",hoyo?:import("./hoyolab.js").HoyoImport,configuredCones?:Record<string,{id:string,superimposition:number}>,audit?:Record<string,number>,dropped?:Record<string,number> }}
 */
export function parseInventory(input, catalog) {
  let file = input
  if (typeof input === 'string') {
    requireValid(input.length <= 10 * 1024 * 1024, 'JSON инвентаря слишком велик')
    try {
      file = JSON.parse(input.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('Не удалось прочитать JSON инвентаря')
    }
  }
  requireValid(file && typeof file === 'object' && !Array.isArray(file), 'Нужен JSON HSR Scanner')
  if (isFribbels(file)) return parseFribbels(file, catalog)
  const {
    source,
    version,
    relics,
    light_cones: lightcones = [],
    characters: roster = [],
  } = /** @type {Record<string,unknown>} */ (file)
  requireValid(
    Array.isArray(relics) && (source === undefined || source === 'HSR-Scanner'),
    'Нужен JSON HSR Scanner с массивом relics',
  )
  requireValid(version === undefined || integer(version, 1, 4), 'Версия HSR Scanner не поддерживается')
  requireValid(
    relics.length <= 10000 &&
      Array.isArray(lightcones) &&
      lightcones.length <= 5000 &&
      Array.isArray(roster) &&
      roster.length <= 500,
    'Неверный формат или размер инвентаря',
  )
  const pieces = [],
    cones = [],
    characters = [],
    warnings = []
  const alternatives = new Map()
  const rejected = new Map()
  const ids = new Set(),
    equippedSlots = new Map()
  const sets = setKinds(catalog)
  for (const [index, row] of relics.entries()) {
    try {
      const { item, high, values } = readPiece(row, index, catalog, sets)
      requireValid(!ids.has(item.id), 'Повторный номер реликвии')
      if (high.spd !== item.subStats.spd) alternatives.set(item, { high, values })
      ids.add(item.id)
      const slotKey = item.owner + '/' + item.slot
      if (item.owner) equippedSlots.set(slotKey, (equippedSlots.get(slotKey) ?? 0) + 1)
      pieces.push(item)
    } catch (error) {
      const reason = error.message
      const group = rejected.get(reason) ?? { count: 0, first: index + 1 }
      rejected.set(reason, { ...group, count: group.count + 1 })
    }
  }
  for (const [reason, group] of rejected)
    warnings.push(reason + ' · пропущено ' + group.count + ' (первый №' + group.first + ')')
  const items = pieces.filter((item) => !item.owner || equippedSlots.get(item.owner + '/' + item.slot) === 1)
  if (items.length < pieces.length)
    warnings.push(
      'В одном слоте указано несколько реликвий. Пропущено ' + (pieces.length - items.length) + '.',
    )
  const rows = items.flatMap((item, index) =>
    alternatives.has(item) ? [{ index, low: { ...item.subStats }, ...alternatives.get(item) }] : [],
  )
  if (rows.length)
    warnings.unshift(
      'Сканер скрывает часть скорости. У ' +
        rows.length +
        ' реликвий подходят несколько значений. Границы рассчитаны по уровню и числу усилений каждой вещи.',
    )
  // Kel-Z _uid identifies a row within one scan. Never confuse it with
  // the account ID in metadata or with the five-digit cone model.
  const copies = new Map()
  const conflicts = new Set()
  let duplicates = 0
  for (const row of lightcones) {
    if (!row || !integer(row.superimposition, 1, 5)) continue
    const growth = coneGrowth(row.level, row.ascension)
    if (!growth) continue
    const id = catalogId(catalog.lightcones, row.id, row.name)
    if (!catalog.lightcones.some((l) => l.id === id)) continue
    let meta
    try {
      meta = ownership(row)
    } catch {
      continue
    }
    const copyId = row._uid
    const cone = { id, superimposition: row.superimposition, ...growth, ...meta }
    if (copyId == null) cones.push(cone)
    else if (typeof copyId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(copyId)) {
      const first = copies.get(copyId)
      if (first) {
        duplicates++
        if (JSON.stringify(first) !== JSON.stringify(cone)) conflicts.add(copyId)
      } else copies.set(copyId, cone)
    }
  }
  for (const [copyId, cone] of copies) if (!conflicts.has(copyId)) cones.push({ ...cone, copyId })
  if (duplicates)
    warnings.push(
      'Повторный номер конуса · ' +
        duplicates +
        '. Одинаковые записи учтены один раз. Копий с противоречивыми данными исключено · ' +
        conflicts.size +
        '.',
    )
  const coneCounts = new Map()
  for (const { owner } of cones) if (owner) coneCounts.set(owner, (coneCounts.get(owner) ?? 0) + 1)
  const ambiguous = cones.filter((c) => c.owner && coneCounts.get(c.owner) > 1)
  if (ambiguous.length) {
    for (const c of ambiguous) {
      c.owner = null
      c.ambiguous = true
    }
    warnings.push(
      'У одного персонажа указано несколько конусов. С неясным владельцем · ' +
        ambiguous.length +
        '. Подбор по аккаунту и редактор героя пропускают их. Проверьте владельцев в выгрузке.',
    )
  }
  let wrongPath = 0
  for (const cone of cones) {
    if (!cone.owner) continue
    const ownerPath = catalog.characters.find((c) => c.id === cone.owner)?.path
    const conePath = catalog.lightcones.find((l) => l.id === cone.id)?.path
    if (ownerPath && conePath && ownerPath !== conePath) {
      wrongPath++
    }
  }
  if (wrongPath)
    warnings.push(
      'На героях надеты конусы другого Пути · ' + wrongPath + '. Учитываются только базовые характеристики.',
    )
  let invalidRanks = 0
  let partial = false
  const missingSpecial = []
  for (const row of roster) {
    if (!row || !finalAscension(row.level, row.ascension) || !integer(row.eidolon, 0, 6) || !row.skills)
      continue
    const charId = catalogId(catalog.characters, row.id, row.name)
    const hero = catalog.characters.find((c) => c.id === charId)
    if (!hero || characters.some((c) => c.charId === charId)) continue
    const { basic, skill, ult, talent } = row.skills
    if (!integer(basic, 1, 6) || ![skill, ult, talent].every((n) => integer(n, 1, 10))) continue
    const extra = specialTraces(hero.path)
    const ranks = {
      elation: row.skills.elation,
      memo: row.memosprite?.skill,
      memoTalent: row.memosprite?.talent,
    }
    for (const [key, max] of Object.entries(extra)) {
      if (integer(ranks[key], 1, max)) extra[key] = ranks[key]
      else missingSpecial.push(hero.name ?? hero.nameEn ?? charId)
    }
    if (
      !row.traces ||
      Object.values(row.traces).filter(Boolean).length < 13 ||
      (row.memosprite && hero.path !== 'Memory') ||
      (row.skills.elation && hero.path !== 'Elation')
    )
      partial = true
    const ex = scanRank(charId, row.affinitive_eidolons)
    if (ex.invalid) invalidRanks++
    const inactiveTraces = inactiveAt(
      row.level,
      Array.from({ length: 10 }, (_, i) => i + 1).filter((n) => row.traces?.['stat_' + n] === false),
    )
    characters.push({
      charId,
      ...(row.level < 80 ? { level: row.level } : {}),
      eidolon: row.eidolon,
      ...(ex.affinitive != null ? { affinitive: ex.affinitive } : {}),
      skillLevels: { basic, skill, ult, talent, ...extra },
      ...(inactiveTraces.length ? { inactiveTraces } : {}),
    })
  }
  if (cones.length < lightcones.length || characters.length < roster.length)
    warnings.push(
      'Учтены конусы с известным уровнем и возвышением и герои 70–80 после последнего возвышения. Пропущено конусов ' +
        (lightcones.length - cones.length) +
        ', персонажей ' +
        (roster.length - characters.length) +
        '.',
    )
  if (missingSpecial.length)
    warnings.push(
      'Не распознаны некоторые уровни навыков Радости или умений духа памяти. Для них приняты максимальные уровни. Проверьте героев — ' +
        [...new Set(missingSpecial)].join(', ') +
        '.',
    )
  if (invalidRanks)
    warnings.push(
      'В файле есть неизвестные или некорректные Судьбоносные Эйдолоны. Затронуто героев · ' +
        invalidRanks +
        '. Проверьте их вручную.',
    )
  if (partial)
    warnings.push(
      'Перенесены эйдолоны, уровни умений и доступные отметки малых следов. Проверьте их у героя. Крупные пассивные следы считаются открытыми.',
    )
  return {
    items,
    cones,
    characters,
    skipped: relics.length - items.length,
    warnings,
    ...(rows.length ? { speedBounds: { model: 'low', rows } } : {}),
  }
}

// Railcraft: one entry per active set. Four pieces include the two-piece bonus.
export function relicBonuses(rel = {}) {
  const sets = new Map()
  if (rel?.items) {
    for (const { setId } of rel.items) sets.set(setId, 1 + (sets.get(setId) || 0))
  } else if (rel) {
    if (rel.set4) sets.set(rel.set4, 4)
    for (const id of [rel.set2, rel.set2b, ...(rel.pair || [])]) if (id && !sets.has(id)) sets.set(id, 2)
  }
  const bonuses = []
  for (const [id, n] of sets) if (n >= 2) bonuses.push({ id, pieces: n >= 4 ? 4 : 2 })
  return bonuses
}

/** @param {Item[]} items @param {string} charId */
export function equipped(items, charId) {
  return items.filter((i) => i.owner === charId).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
}

// Merge sorted rows with the next slot. One cursor per retained prefix avoids
// constructing or iterating the full Cartesian product. Equal scores prefer
// smaller rank sums for variety when a large inventory has many ties.
function extend(rows, bucket, limit) {
  const next = []
  const cursors = rows.map(() => 0)
  while (next.length < limit) {
    let best = -1,
      score = -Infinity,
      rank = Infinity
    for (let i = 0; i < rows.length; i++) {
      const candidate = bucket[cursors[i]]
      if (!candidate) continue
      const sum = rows[i].score + candidate.score
      const tie = rows[i].rank + cursors[i]
      if (sum > score || (sum === score && tie < rank)) {
        best = i
        score = sum
        rank = tie
      }
    }
    if (best === -1) break
    const item = bucket[cursors[best]++].item
    next.push({ score, rank, items: [...rows[best].items, item] })
  }
  return next
}

// Two prefixes that still need the same set pieces have exactly the same
// possible suffixes. Keep a separate top K for each of those states, but
// count all combinations, including the discarded low-score prefixes.
function constrained(buckets, sets, limit) {
  const ids = Object.keys(sets)
  const required = Object.values(sets)
  requireValid(
    required.every((n) => n === 2 || n === 4) && required.reduce((a, b) => a + b, 0) <= 6,
    'Проверьте число частей каждого комплекта.',
  )
  let states = [{ need: required, total: 1, rows: [{ items: [], score: 0, rank: 0 }] }]
  for (const [index, slot] of SLOTS.entries()) {
    const groups = Map.groupBy(
      buckets[slot].sort((a, b) => b.score - a.score),
      (x) => ids.indexOf(x.item.setId),
    )
    const next = new Map()
    for (const prefix of states)
      for (const [id, pieces] of groups) {
        const need = prefix.need.map((n, i) => (i === id && n > 0 ? n - 1 : n))
        if (need.reduce((a, b) => a + b, 0) > SLOTS.length - index - 1) continue
        const key = need.join(',')
        const state = next.get(key) ?? { need, rows: [], total: 0 }
        state.total += prefix.total * pieces.length
        const rows = extend(prefix.rows, pieces, limit)
        state.rows = state.rows.length
          ? state.rows
              .concat(rows)
              .sort((a, b) => b.score - a.score || a.rank - b.rank)
              .slice(0, limit)
          : rows
        next.set(key, state)
      }
    states = [...next.values()]
  }
  return states[0] ?? { rows: [], total: 0 }
}
/** Prepare the same eligible items and scores for both inventory search modes.
 * @param {Item[]} items
 * @param {{charId?:string,includeLocked?:boolean,includeEquipped?:boolean,limit?:number,filter?:(item:Item)=>boolean,score?:(item:Item)=>number,sets?:Record<string,number>,exclude?:Set<string>}} [options]
 * @returns {Record<Slot,{item:Item,score:number}[]>}
 */
export function prepareBuckets(items, options = {}) {
  const { charId, includeLocked = false, includeEquipped = false, filter, score } = options
  const buckets = Object.fromEntries(SLOTS.map((slot) => [slot, []]))
  const seen = new Set()
  for (const item of items) {
    const own = Boolean(item.owner && item.owner === charId)
    if (!own && ((item.locked && !includeLocked) || (item.owner && !includeEquipped))) continue
    if (filter && !filter(item)) continue
    requireValid(
      !seen.has(item.id) && SLOTS.includes(item.slot),
      'Повторный номер или неверный слот реликвии',
    )
    seen.add(item.id)
    const value = score ? score(item) : item.level + (own ? 16 : 0)
    requireValid(Number.isFinite(value), 'Ошибка оценки реликвии')
    buckets[item.slot].push({ item, score: value })
  }
  return buckets
}
/** Exact top K by additive prefilter score. Combat ranking is separate.
 * @param {Item[]} items
 * @param {{charId?:string,includeLocked?:boolean,includeEquipped?:boolean,limit?:number,filter?:(item:Item)=>boolean,score?:(item:Item)=>number,sets?:Record<string,number>,exclude?:Set<string>}} [options]
 * @returns {{variants:Item[][],total:number,truncated:boolean,bySlot:Record<Slot,number>}}
 */
export function combinations(items, options = {}) {
  return topOutfits(prepareBuckets(items, options), options)
}
/** @param {ReturnType<typeof prepareBuckets>} buckets
 * @param {{limit?:number,sets?:Record<string,number>,exclude?:Set<string>}} options
 * @returns {{variants:Item[][],total:number,truncated:boolean,bySlot:Record<Slot,number>}} */
export function topOutfits(buckets, options) {
  const limit = options.limit ?? 64
  requireValid(integer(limit, 1, 1024), 'Лимит вариантов от 1 до 1024')
  const bySlot = /** @type {Record<Slot,number>} */ (
    Object.fromEntries(SLOTS.map((slot) => [slot, buckets[slot].length]))
  )
  // The current six unique items make at most one combination. Keep one
  // extra row so excluding it doesn't consume the last alternative.
  const omit = options.exclude?.size === SLOTS.length ? options.exclude : undefined
  const { total, rows } = constrained(buckets, options.sets ?? {}, limit + Number(!!omit))
  const optionsOnly = omit ? rows.filter((row) => !row.items.every((piece) => omit.has(piece.id))) : rows
  const variants = optionsOnly.slice(0, limit).map((row) => row.items)
  return { variants, bySlot, total, truncated: total > variants.length + rows.length - optionsOnly.length }
}
