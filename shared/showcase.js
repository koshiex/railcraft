// Local, raw Enka.Network HSR response. Read only the public character records.
// https://pkg.go.dev/github.com/kirinyoku/enkanetwork-go/client/hsr#AvatarDetail
// https://github.com/Mar-7th/StarRailRes/tree/master/index_new/en
import {
  integer,
  MAINS,
  parseInventory,
  requireValid,
  setKinds,
  SLOTS,
  subValue,
  validatePiece,
} from './inventory.js'
import { finalAscension, hasNovaflare } from './progression.js'

// 5★ main affix IDs follow the slot-specific game table, starting at 1.
// Rope has a different order from the main stat menu.
const mains = { ...MAINS, rope: ['breakEffect', 'energyRegen', 'hpPct', 'atkPct', 'defPct'] }
const subs = [
  'hp',
  'atk',
  'def',
  'hpPct',
  'atkPct',
  'defPct',
  'spd',
  'critRate',
  'critDmg',
  'effectHitRate',
  'effectRes',
  'breakEffect',
]
const passives = [101, 102, 103, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210]

function readTraceLevels(hero) {
  if (!Array.isArray(hero.skillTreeList) || hero.skillTreeList.length > 64) return
  const nodes = new Map()
  for (const node of hero.skillTreeList) {
    if (!Number.isInteger(node?.pointId)) return
    const { level = 0 } = node
    if (!integer(level, 0, 10)) return
    // Novaflare versions can use a leading 1 before the base avatar ID.
    const owner = Math.floor(node.pointId / 1000)
    if (owner !== hero.avatarId && owner !== 10000 + hero.avatarId) return
    const id = node.pointId % 1000
    if (nodes.has(id)) return
    nodes.set(id, level)
  }
  return {
    skills: {
      basic: nodes.get(1),
      skill: nodes.get(2),
      ult: nodes.get(3),
      talent: nodes.get(4),
      elation: nodes.get(420),
    },
    traces: Object.fromEntries(
      passives.map((id) => [id >= 201 ? 'stat_' + (id - 200) : 'ability_' + (id - 100), nodes.get(id) === 1]),
    ),
    memosprite:
      nodes.has(301) || nodes.has(302) ? { skill: nodes.get(301), talent: nodes.get(302) } : undefined,
  }
}

function readRelic(row, owner, sets) {
  // e.g. 61083 is rarity 5, set 108, slot 3 (Body). The template ID is
  // not an instance ID and can be shared across multiple characters.
  requireValid(integer(row?.tid, 60000, 69999), 'Поддерживаются реликвии 5★')
  const index = row.tid % 10
  const slot = SLOTS[index - 1]
  const setId = String(Math.floor(row.tid / 10) % 1000)
  requireValid(slot && (row.type === undefined || row.type === index), 'Некорректный слот')
  requireValid(integer(row.mainAffixId, 1, mains[slot].length), 'Неизвестная основная характеристика')
  const main = mains[slot][row.mainAffixId - 1]
  const { level = 0, subAffixList } = row
  requireValid(integer(level, 0, 15), 'Уровень вне диапазона 0–15')
  requireValid(Array.isArray(subAffixList) && subAffixList.length <= 4, 'Ошибка списка доп. характеристик')
  const subStats = {}
  let rolls = 0
  for (const line of subAffixList) {
    requireValid(integer(line?.affixId, 1, subs.length), 'Неизвестная дополнительная характеристика')
    const key = subs[line.affixId - 1]
    requireValid(!Object.hasOwn(subStats, key), 'Повтор дополнительной характеристики')
    subStats[key] = subValue(key, line.cnt, line.step === undefined ? 0 : line.step)
    rolls += line.cnt
  }
  // Check the explicit count before projection. Equal stats can arise from
  // e.g. four high rolls or five low rolls in the same affix group.
  const initial = rolls - Math.floor(level / 3)
  requireValid(initial === 3 || initial === 4, 'Число усилений не соответствует уровню')
  const item = {
    id: 'enka_' + owner + '_' + slot,
    slot,
    setId,
    level,
    rarity: /** @type {const} */ (5),
    main,
    subStats,
    owner,
    locked: false,
  }
  validatePiece(item, sets)
  return item
}

/**
 * @param {unknown} input
 * @param {Parameters<typeof parseInventory>[1]} catalog
 * @returns {ReturnType<typeof parseInventory>}
 */
export function parseShowcase(input, catalog) {
  let file = input
  if (typeof input === 'string') {
    requireValid(input.length <= 10 * 1024 * 1024, 'Слишком большой JSON Enka.Network')
    try {
      file = JSON.parse(input.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('Не удалось прочитать JSON Enka.Network')
    }
  }
  const root = /** @type {{detailInfo?:{avatarDetailList?:unknown},avatarDetailList?:unknown}} */ (file)
  const avatars = root?.detailInfo?.avatarDetailList ?? root?.avatarDetailList
  requireValid(
    Array.isArray(avatars) && avatars.length <= 500,
    'Нужен JSON открытой витрины Enka.Network HSR с массивом detailInfo.avatarDetailList',
  )
  const seen = new Set()
  const mismatches = []
  const sets = setKinds(catalog)
  const items = [],
    characters = [],
    cones = []
  const rejected = new Map()
  const reject = (reason) => rejected.set(reason, (rejected.get(reason) || 0) + 1)
  let total = 0
  for (const hero of avatars) {
    const rows = Array.isArray(hero?.relicList) ? hero.relicList : []
    total += rows.length
    const id = hero?.avatarId
    if (
      !integer(id, 1000, 9999) ||
      !finalAscension(hero.level, hero.promotion) ||
      seen.has(id) ||
      !catalog.characters.some((c) => c.id === String(id))
    )
      continue
    seen.add(id)
    const owner = String(id)
    // No value may just mean an omitted protobuf field. Even standard
    // point IDs aren't authoritative for the active version.
    if (hasNovaflare(owner) && hero.enhancedId !== undefined && hero.enhancedId !== 1)
      mismatches.push(catalog.characters.find((c) => c.id === owner)?.name ?? owner)
    const { rank = 0, equipment } = hero
    characters.push({
      id,
      level: hero.level,
      ascension: hero.promotion,
      eidolon: rank,
      ...readTraceLevels(hero),
    })
    if (equipment) {
      cones.push({
        id: Number.isInteger(equipment.tid) ? equipment.tid : null,
        level: equipment.level,
        // Enka protobuf omits zero fields. At level 20 this means 20/20.
        ascension: equipment.promotion === undefined && equipment.level === 20 ? 0 : equipment.promotion,
        superimposition: equipment.rank,
        location: owner,
      })
    }
    if (rows.length > SLOTS.length || (hero.relicList != null && !Array.isArray(hero.relicList))) {
      reject('Неверный список реликвий')
      continue
    }
    const equipped = new Map()
    for (const row of rows) {
      try {
        const item = readRelic(row, owner, sets)
        equipped.set(item.slot, equipped.has(item.slot) ? null : item)
      } catch (error) {
        reject(error.message)
      }
    }
    for (const item of equipped.values()) {
      if (item) items.push(item)
      else reject('Повтор слота')
    }
  }
  // Share roster, Path and Light Cone validation with HSR Scanner. Never send
  // exact substats through its OCR reconstruction or copy account metadata.
  const result = parseInventory({ relics: [], characters, light_cones: cones }, catalog)
  if (mismatches.length)
    result.warnings.unshift(
      'Версия в витрине отличается от Novaflare или не распознана. В расчёте используются обновлённые способности. Проверьте в игре — ' +
        mismatches.join(', ') +
        '.',
    )
  if (!avatars.length) result.warnings.push('Открытая витрина Enka.Network пуста.')
  if (seen.size < avatars.length)
    result.warnings.push(
      'Пропущены повторы, неизвестные герои и персонажи без последнего возвышения. Всего ' +
        (avatars.length - seen.size) +
        '.',
    )
  for (const [reason, n] of rejected) result.warnings.push(reason + ' · ' + n)
  return { ...result, origin: /** @type {const} */ ('enka'), items, skipped: total - items.length }
}
