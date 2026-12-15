// Shared by the in-browser importer and the optional DevTools panel.
// Project to bounded game fields before any transfer. Never spread input objects,
// including properties, as even nested records contain names, URLs and metadata.
// https://github.com/seriaati/genshin.py/blob/eecb263f7f1ecaef467eabc005c690bf42adf080/genshin/models/starrail/character.py
export const hoyoSource = 'Railcraft-HoYoLAB'
// A directory alone is not a usable file. During a live page refresh
// it can be the first of two responses, before the actual detailed cards.
export class HoyoOverview extends Error {}
const cardShape = (value) =>
  value &&
  typeof value === 'object' &&
  'id' in value &&
  'rank' in value &&
  Array.isArray(value.relics) &&
  ('ornaments' in value || 'skills' in value || 'equip' in value)

export function isHoYoLab(value) {
  return Boolean(
    value?.source === hoyoSource ||
    Array.isArray(value?.avatar_list) ||
    Array.isArray(value?.data?.avatar_list) ||
    (Array.isArray(value) && value.some(cardShape)) ||
    cardShape(value),
  )
}

function int(value, max) {
  if (typeof value === 'string' && /^\d{1,8}$/.test(value)) value = Number(value)
  return Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null
}
function flag(value) {
  return typeof value === 'boolean' ? value : undefined
}
function list(rows, limit, read) {
  if (!Array.isArray(rows)) return []
  if (rows.length > limit) throw new Error('Слишком большой размер списка в данных HoYoLAB.')
  return rows.map(read)
}
function displayed(v) {
  if (typeof v === 'number') v = String(v)
  if (typeof v !== 'string' || v.length > 24) return null
  const stripped = v.trim().replace(/^\+/, '').replace(/\s+%$/, '%').replace(',', '.')
  return /^\d{1,4}(?:\.\d{1,6})?%?$/.test(stripped) ? stripped : null
}
function property(p) {
  return {
    property_type: int(p?.property_type, 999),
    value: displayed(p?.value),
    ...(p?.times != null && { times: int(p.times, 6) }),
    ...(p?.is_preview === true && { is_preview: true }),
  }
}
function relic(r) {
  return {
    id: int(r?.id, 99999),
    pos: int(r?.pos, 6),
    rarity: int(r?.rarity, 5),
    level: int(r?.level, 15),
    main_property: r?.main_property ? property(r.main_property) : null,
    properties: list(r?.properties, 12, property),
  }
}
function skill(s) {
  return {
    point_id: int(s?.point_id, 19999999),
    level: int(s?.level, 15),
    ...(flag(s?.is_activated) != null && { is_activated: s.is_activated }),
    ...(flag(s?.is_rank_work) != null && { is_rank_work: s.is_rank_work }),
  }
}
function unit(row, cap) {
  const promotion = row?.promotion ?? row?.ascension
  return {
    id: int(row?.id, cap),
    level: int(row?.level, 80),
    rank: int(row?.rank, 6),
    ...(promotion != null && { promotion: int(promotion, 6) ?? -1 }),
  }
}
// Only our own portable copy can carry the player's explicit choices.
// The source's actual level and promotion are never overwritten.
function adjustments(input) {
  const value = {}
  if (input?.hero === 6) value.hero = 6
  if (Number.isInteger(input?.cone) && input.cone >= 0 && input.cone <= 6) value.cone = input.cone
  if (input?.ranks === 1) value.ranks = 1
  if (input?.ex === 0 || input?.ex === 1) value.ex = input.ex
  return Object.keys(value).length ? { adjustments: value } : {}
}
function card(row, local) {
  const servant = row?.servant_detail ?? row?.memosprite
  return {
    ...unit(row, 9999),
    ...adjustments(local && row?.adjustments),
    equip: row?.equip ? unit(row.equip, 99999) : null,
    skills: list(row?.skills, 96, skill),
    servant_detail: { servant_skills: list(servant?.servant_skills ?? servant?.skills, 32, skill) },
    ...(Array.isArray(row?.ex_ranks) && {
      ex_ranks: list(row.ex_ranks, 6, (r) => ({
        id: int(r?.id, 9999999),
        is_unlocked: flag(r?.is_unlocked) ?? null,
      })),
    }),
    relics: list(row?.relics, 12, relic),
    ornaments: list(row?.ornaments, 12, relic),
  }
}

export function hoyoSnapshot(value) {
  if (value?.retcode != null && int(value.retcode, 0) !== 0)
    throw new Error('HoYoLAB не отдал данные. Проверьте вход и выбранный сервер в Боевой хронике.')
  if (!isHoYoLab(value)) throw new Error('Нужны данные персонажей HoYoLAB для Honkai: Star Rail.')
  if (value.source === hoyoSource && value.version !== 1) throw new Error('Неизвестная версия файла HoYoLAB.')
  const rows = value.data?.avatar_list ?? value.avatar_list ?? (Array.isArray(value) ? value : [value])
  if (!Array.isArray(rows) || !rows.length) throw new Error('В данных HoYoLAB нет персонажей.')
  if (rows.length > 500) throw new Error('Слишком большой размер списка в данных HoYoLAB.')
  if (!rows.some(cardShape)) {
    if (rows.some((row) => int(row?.id, 9999) && int(row?.level, 80)))
      throw new HoyoOverview('Откройте полный список «Мои персонажи» в Боевой хронике HoYoLAB.')
    throw new Error('Не удалось распознать карточки HoYoLAB.')
  }
  return {
    source: hoyoSource,
    version: 1,
    avatar_list: rows.map((row) => card(row, value.source === hoyoSource)),
  }
}
