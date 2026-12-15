import {
  SLOTS,
  SUB_STATS,
  MAINS,
  rolls,
  integer,
  mainValue,
  legalValues,
  validatePiece,
  requireValid as check,
} from './affixes.js'

// HSR Battle Records property_type is a stat code, not an Enka affix id.
// https://github.com/Anyrainel/GGStarRail/blob/4f30bd2bc806adcf5294e2a7443fda713295e5e2/src/providers/hoyolab/schema.ts
const type = {
  27: 'hp',
  29: 'atk',
  31: 'def',
  32: 'hpPct',
  33: 'atkPct',
  34: 'defPct',
  51: 'spd',
  52: 'critRate',
  53: 'critDmg',
  54: 'energyRegen',
  55: 'outgoingHeal',
  56: 'effectHitRate',
  57: 'effectRes',
  59: 'breakEffect',
  12: 'dmgBonus_Physical',
  14: 'dmgBonus_Fire',
  16: 'dmgBonus_Ice',
  18: 'dmgBonus_Thunder',
  20: 'dmgBonus_Wind',
  22: 'dmgBonus_Quantum',
  24: 'dmgBonus_Imaginary',
}
const flat = (key) => ['hp', 'atk', 'def', 'spd'].includes(key)
const near = (a, b) => Math.abs(a - b) < 1e-6
function amount(key, value) {
  check(typeof value === 'string' && !(flat(key) && value.endsWith('%')), 'Неверная единица характеристики')
  return Number(value.replace('%', ''))
}
function options(key, display) {
  const group = rolls[key]
  const exact = group.display.get(display)
  if (exact) return exact.options
  // Some exporters retain a fractional SPD or an untruncated percentage.
  const possible = []
  for (const row of group.display.values())
    for (const r of row.options) {
      if (near(display, flat(key) ? r.value : r.value * 100)) possible.push(r)
    }
  check(possible.length, 'Значение не совпадает с усилениями 5★')
  return possible
}
function substats(rows, main, level) {
  const found = new Map()
  const actual = rows.filter((row) => !row.is_preview)
  check(actual.length <= 4, 'Лишние дополнительные характеристики')
  // The record normally counts the initial roll. A manual copy of the
  // visible increments can omit it. Only use that convention for an
  // entire relic if every count is present and their sum proves it.
  const min = 3 + Math.floor(level / 3)
  const plusOne =
    actual.every((p) => Number.isInteger(p.times)) &&
    integer(
      actual.reduce((n, p) => n + p.times + 1, 0),
      min,
      min + 1,
    )
  for (const p of actual) {
    const key = type[p.property_type]
    check(
      SUB_STATS.includes(key) && key !== main && !found.has(key),
      'Неизвестная или повторная характеристика',
    )
    const choices = options(key, amount(key, p.value))
    const count = plusOne ? p.times + 1 : p.times
    found.set(key, count ? choices.filter((v) => v.count === count) : choices)
  }
  return legalValues(level, [...found])
}

export function readHoyoRelic(row, owner, sets) {
  check(row.rarity === 5 && integer(row.id, 60000, 69999), 'Поддерживаются реликвии 5★')
  check(integer(row.level, 0, 15), 'Неизвестный уровень реликвии')
  const slot = SLOTS[row.pos - 1]
  check(slot && row.id % 10 === row.pos, 'Номер предмета и слот расходятся')
  const prop = row.main_property
  check(prop && !prop.is_preview, 'В краткой карточке скрыты характеристики')
  const main = type[prop.property_type]
  check(MAINS[slot].includes(main), 'Неверная основная характеристика')
  const v = amount(main, prop.value)
  const stat = mainValue(main, row.level)
  const full = flat(main) ? stat : stat * 100
  const shown = flat(main) ? Math.floor(stat) : Math.floor(stat * 1000 + 1e-7) / 10
  check(near(v, full) || near(v, shown), 'Основная характеристика не соответствует уровню')
  const { low, high, values } = substats(row.properties, main, row.level)
  const item = {
    id: 'hoyo_' + owner + '_' + slot,
    slot,
    setId: String(Math.floor(row.id / 10) % 1000),
    rarity: /** @type {const} */ (5),
    level: row.level,
    main,
    subStats: low,
    owner,
    locked: false,
  }
  validatePiece(item, sets)
  return { item, high, values }
}
