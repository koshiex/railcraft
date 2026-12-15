/** @typedef {'head'|'hands'|'body'|'feet'|'sphere'|'rope'} Slot */
/** @typedef {{ id:string, slot:Slot, setId:string, rarity:5, level:number, main:string, subStats:Record<string,number>, owner:string|null, locked:boolean }} Item */
/** @typedef {{ id:string, name?:string, nameEn?:string, kind?:string, path?:string }} Entry */
/** @typedef {{ relics:readonly Entry[], characters:readonly Entry[], lightcones:readonly Entry[] }} InventoryCatalog */

/** @type {Slot[]} */
export const SLOTS = ['head', 'hands', 'body', 'feet', 'sphere', 'rope']
export const elements = ['Physical', 'Fire', 'Ice', 'Thunder', 'Wind', 'Quantum', 'Imaginary']
const percent = ['hpPct', 'atkPct', 'defPct']
export const MAINS = {
  head: ['hp'],
  hands: ['atk'],
  body: [...percent, 'critRate', 'critDmg', 'outgoingHeal', 'effectHitRate'],
  feet: [...percent, 'spd'],
  sphere: [...percent, ...elements.map((e) => 'dmgBonus_' + e)],
  rope: [...percent, 'breakEffect', 'energyRegen'],
}
export const subKeys = {
  HP: 'hp',
  ATK: 'atk',
  DEF: 'def',
  SPD: 'spd',
  HP_: 'hpPct',
  ATK_: 'atkPct',
  DEF_: 'defPct',
  'CRIT Rate_': 'critRate',
  'CRIT DMG_': 'critDmg',
  'Effect Hit Rate_': 'effectHitRate',
  'Effect RES_': 'effectRes',
  'Break Effect_': 'breakEffect',
}
export const SUB_STATS = Object.values(subKeys)

// Numeric affix constants, 5★ groups 51–56 and 5.
// https://github.com/DimbreathBot/TurnBasedGameData/tree/main/ExcelOutput
// RelicMainAffixConfig / RelicSubAffixConfig. Ratios are fractions, not percentage points.
const mainAffix = {
  hp: [112.896, 39.5136],
  atk: [56.448, 19.7568],
  hpPct: [0.06912, 0.024192],
  atkPct: [0.06912, 0.024192],
  defPct: [0.0864, 0.03024],
  critRate: [0.05184, 0.018144],
  critDmg: [0.10368, 0.036288],
  spd: [4.032, 1.4],
  outgoingHeal: [0.055296, 0.019354],
  effectHitRate: [0.06912, 0.024192],
  dmgBonus: [0.062208, 0.021773],
  breakEffect: [0.10368, 0.036288],
  energyRegen: [0.031104, 0.010886],
}
const subAffix = {
  hp: [33.87004, 4.233755],
  atk: [16.935019, 2.116877],
  def: [16.935019, 2.116877],
  hpPct: [0.03456, 0.00432],
  atkPct: [0.03456, 0.00432],
  defPct: [0.0432, 0.0054],
  spd: [2, 0.3],
  critRate: [0.02592, 0.00324],
  critDmg: [0.05184, 0.00648],
  effectHitRate: [0.03456, 0.00432],
  effectRes: [0.03456, 0.00432],
  breakEffect: [0.05184, 0.00648],
}

/** @param {unknown} check @param {string} message @returns {asserts check} */
function requireValid(check, message) {
  if (!check) throw new Error(message)
}
function integer(n, min, max) {
  return Number.isInteger(n) && n >= min && n <= max
}
function rawValue([base, step], count, steps) {
  return Math.round((count * base + steps * step) * 1e6) / 1e6
}

/** @param {string} key @param {number} count @param {number} steps */
export function subValue(key, count, steps) {
  requireValid(
    Object.hasOwn(subAffix, key) && integer(count, 1, 6) && integer(steps, 0, 2 * count),
    'Некорректное число или качество усилений',
  )
  return rawValue(subAffix[key], count, steps)
}

/** @param {string} main @param {number} level */
export function mainValue(main, level) {
  const key = MAINS.sphere.includes(main) && main.startsWith('dmgBonus_') ? 'dmgBonus' : main
  requireValid(
    Object.hasOwn(mainAffix, key) && integer(level, 0, 15),
    'Некорректная основная характеристика или уровень',
  )
  return rawValue(mainAffix[key], 1, level)
}

// A line can receive at most five upgrades. Recover truncated values by matching
// all legal sums rather than multiplying the displayed number by an average roll.
function buildRollTable(key) {
  const percentStat = !['hp', 'atk', 'def', 'spd'].includes(key)
  const display = new Map()
  const normalized = new Map()
  for (let n = 1; n <= 6; n++) {
    for (let extra = 0; extra <= 2 * n; extra++) {
      const value = rawValue(subAffix[key], n, extra)
      const read = percentStat ? Math.floor(value * 1000 + 1e-7) / 10 : Math.floor(value)
      if (!display.has(read)) {
        // Preserve reads from older saved profiles. New scanner rows must
        // additionally match a precise roll AND the counts on the item.
        const row = { value: key === 'spd' ? read : value, counts: new Set(), options: [] }
        display.set(read, row)
        normalized.set(row.value, row)
      }
      display.get(read).counts.add(n)
      display.get(read).options.push({ value, count: n })
      // Enka preserves fractional SPD and can distinguish flat ATK/DEF rolls
      // with the same displayed value. Keep the scanner's lookup unchanged.
      if (!normalized.has(value)) normalized.set(value, { value, counts: new Set() })
      normalized.get(value).counts.add(n)
    }
  }
  return { display, normalized }
}
export const rolls = Object.fromEntries(SUB_STATS.map((key) => [key, buildRollTable(key)]))

/** Different counts may sum to the same amount. Preserve every valid reading.
 * @param {string} key @param {number} value @returns {number[]} */
export function lineCounts(key, value) {
  return [...(rolls[key]?.normalized.get(value)?.counts ?? [])]
}

/** @param {{subStats:Record<string,number>}} item @returns {number[]} */
export function rollTotals(item) {
  let possible = new Set([0])
  for (const [key, value] of Object.entries(item.subStats)) {
    const next = new Set()
    for (const added of lineCounts(key, value)) for (const current of possible) next.add(current + added)
    possible = next
  }
  return [...possible].sort((a, b) => a - b)
}

function validatePiece(item, sets) {
  const { id, slot, level, setId, rarity, main, subStats, owner, locked } = item
  requireValid(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id), 'Некорректный номер реликвии')
  requireValid(rarity === 5, 'Поддерживаются реликвии 5★')
  requireValid(integer(level, 0, 15), 'Уровень вне диапазона 0–15')
  requireValid(
    SLOTS.includes(slot) && MAINS[slot].includes(main),
    'Слот и основная характеристика несовместимы',
  )
  const kind = slot === 'sphere' || slot === 'rope' ? 'planar' : 'cavern'
  requireValid(sets.get(setId) === kind, 'Неизвестный или несовместимый набор')
  requireValid(owner === null || (typeof owner === 'string' && /^\d{4}$/.test(owner)), 'Неизвестный владелец')
  requireValid(typeof locked === 'boolean', 'Некорректная блокировка')
  const stats = Object.entries(subStats)
  const upgrades = Math.floor(level / 3)
  requireValid(
    stats.length <= 4 && stats.length >= Math.min(4, 3 + upgrades),
    'Неверное число дополнительных характеристик',
  )
  for (const [key, value] of stats) {
    const row = SUB_STATS.includes(key) && rolls[key].normalized.get(value)
    requireValid(row && key !== main, 'Невозможная дополнительная характеристика')
  }
  const possible = rollTotals(item)
  const legal = [3 + upgrades, 4 + upgrades].some(
    (n) => stats.length === Math.min(4, n) && possible.includes(n),
  )
  requireValid(legal, 'Число усилений не соответствует уровню')
}
const setKinds = (catalog) => new Map(catalog.relics.map((r) => [r.id, r.kind]))

export { integer, requireValid, setKinds, validatePiece }

/** Validate a complete normalized loadout at the API boundary.
 * @param {Item[]} items @param {InventoryCatalog} catalog */
export function validateItems(items, catalog) {
  requireValid(Array.isArray(items) && items.length === 6, 'Нужно ровно шесть реликвий')
  const sets = setKinds(catalog)
  for (const item of items) validatePiece(item, sets)
  for (const key of ['slot', 'id']) {
    requireValid(new Set(items.map((item) => item[key])).size === 6, 'Повторяется реликвия или слот')
  }
  return true
}

// Four lines at most. Compare all *legal* hidden sums. For example a
// displayed +10 SPD at +9 may be 10.1 or 10.4, but never five rolls of 2.
export function legalValues(level, rows) {
  const min = 3 + Math.floor(level / 3)
  const current = {}
  const variants = new Map()
  const initial = new Set()
  let low, high
  function visit(index, count) {
    if (count > min + 1) return
    if (index === rows.length) {
      if (count < min || rows.length !== Math.min(4, count)) return
      initial.add(count - Math.floor(level / 3))
      if (current.spd !== undefined) variants.set(JSON.stringify(current), { ...current })
      if (!low || current.spd < low.spd) low = { ...current }
      if (!high || current.spd > high.spd) high = { ...current }
      return
    }
    const [key, options] = rows[index]
    for (const option of options) {
      current[key] = option.value
      visit(index + 1, count + option.count)
    }
  }
  visit(0, 0)
  requireValid(low, 'Число усилений не соответствует уровню')
  return { low, high, initial, values: [...variants.values()].sort((a, b) => a.spd - b.spd) }
}
