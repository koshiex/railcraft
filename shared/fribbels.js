// HSR Optimizer save files, pinned references in NOTICE. Read only the
// current form and its actual relic lines. No user or optimizer metadata.
import {
  validatePiece,
  setKinds,
  subValue,
  mainValue,
  integer,
  requireValid as ok,
  legalValues,
  SUB_STATS,
  elements,
} from './affixes.js'
import { fribbelsRank } from './affinitive.js'
import { specialTraces } from './progression.js'
// Allowlisted at Fribbels a148c3d / Railcraft 4.7. Do not strip arbitrary revision suffixes.
const boosted = new Set(['1004', '1005', '1006', '1102', '1205', '1212', '1217', '1306', '1307', '1310'])
const parts = new Map(
  Object.entries({
    Head: 'head',
    Hands: 'hands',
    Body: 'body',
    Feet: 'feet',
    PlanarSphere: 'sphere',
    LinkRope: 'rope',
  }),
)
const properties = new Map(
  Object.entries({
    HP: 'hp',
    ATK: 'atk',
    DEF: 'def',
    SPD: 'spd',
    'HP%': 'hpPct',
    'ATK%': 'atkPct',
    'DEF%': 'defPct',
    'CRIT Rate': 'critRate',
    'CRIT DMG': 'critDmg',
    'Effect Hit Rate': 'effectHitRate',
    'Effect RES': 'effectRes',
    'Break Effect': 'breakEffect',
    'Energy Regeneration Rate': 'energyRegen',
    'Outgoing Healing Boost': 'outgoingHeal',
    ...Object.fromEntries(
      elements.map((k) => [(k === 'Thunder' ? 'Lightning' : k) + ' DMG Boost', 'dmgBonus_' + k]),
    ),
  }),
)
const flat = new Set(['hp', 'atk', 'def', 'spd'])
const rawScale = (k, v) => (flat.has(k) ? v : v * 100)
const display = (k, v) => (flat.has(k) ? Math.floor(v + 1e-7) : Math.floor(v * 10 + 1e-7) / 10)
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 0.00004
const canSee = (key, raw, actual) => near(raw, actual) || near(raw, display(key, actual))
function characterId(id, chars) {
  if (typeof id !== 'string') return
  if (chars.has(id)) return id
  if (/^\d{4}b1$/.test(id) && boosted.has(id.slice(0, 4)) && chars.has(id.slice(0, 4))) return id.slice(0, 4)
}
export function isFribbels(root) {
  if (
    !root ||
    typeof root !== 'object' ||
    Array.isArray(root) ||
    root.source != null ||
    root.fileType != null ||
    !Array.isArray(root.relics)
  )
    return false
  if (root.version != null && typeof root.version !== 'string') return false
  if (root.characters != null && !Array.isArray(root.characters)) return false
  return (
    root.relics.some(
      (r) =>
        r &&
        parts.has(r.part) &&
        typeof r.set === 'string' &&
        r.grade != null &&
        r.enhance != null &&
        typeof r.main?.stat === 'string' &&
        Array.isArray(r.substats),
    ) || !!root.characters?.some((x) => typeof x?.id === 'string' && x.form?.characterId === x.id)
  )
}
function possible(row, key, verified) {
  const value = row.value
  ok(Number.isFinite(value) && value > 0, 'Некорректное значение')
  const rolls = row.rolls
  const exactRoll = verified && rolls != null
  let n, t
  if (exactRoll) {
    ok(
      [rolls.low, rolls.mid, rolls.high].every((x) => integer(x, 0, 6)),
      'Несовместимые сведения об усилениях',
    )
    n = rolls.low + rolls.mid + rolls.high
    t = rolls.mid + 2 * rolls.high
    ok(
      integer(n, 1, 6) && (row.addedRolls == null || row.addedRolls === n - 1),
      'Несовместимые сведения об усилениях',
    )
  }
  const candidates = []
  for (let count = n ?? 1; count <= (n ?? 6); count++) {
    for (let steps = t ?? 0; steps <= (t ?? count * 2); steps++) {
      const v = subValue(key, count, steps)
      const full = rawScale(key, v)
      if (verified ? near(value, full) : canSee(key, value, full)) candidates.push({ count, value: v })
    }
  }
  ok(candidates.length, 'Невозможное значение дополнительной характеристики')
  return candidates
}
function lineValues(row, main) {
  ok(row.verified == null || typeof row.verified === 'boolean', 'Некорректный признак точности')
  ok(
    Array.isArray(row.substats) && row.substats.length >= 3 && row.substats.length <= 4,
    'Некорректное число доп. характеристик',
  )
  const pairs = new Map()
  for (const line of row.substats) {
    const key = properties.get(line?.stat)
    ok(SUB_STATS.includes(key) && key !== main && !pairs.has(key), 'Неизвестная или повторная характеристика')
    pairs.set(key, possible(line, key, row.verified === true))
  }
  // A merged relic can retain initialRolls from the preceding copy. Derive
  // the permissible starting line counts from the current lines and level.
  return legalValues(row.enhance, [...pairs])
}
const add = (counter, key) => (counter[key] = (counter[key] || 0) + 1)
const safeId = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)
export function parseFribbels(raw, catalog) {
  ok(isFribbels(raw), 'Неверный файл Fribbels')
  const roster = raw.characters ?? []
  ok(raw.relics.length <= 10000 && roster.length <= 500, 'Слишком много строк в файле Fribbels')
  const chars = new Map(catalog.characters.map((x) => [x.id, x]))
  const cones = new Set(catalog.lightcones.map((x) => x.id))
  const sets = new Map(catalog.relics.map((x) => [x.nameEn, x.id]))
  const kinds = setKinds(catalog)
  const holders = new Map(),
    refs = new Map(),
    idCounts = new Map(),
    slotCounts = new Map(),
    reserved = new Set()
  const audit = Object.create(null),
    dropped = Object.create(null),
    characters = [],
    items = [],
    rows = [],
    configuredCones = {}
  const note = (k) => add(audit, k)
  for (const r of roster) {
    const id = characterId(r?.id, chars)
    if (!id) note('unsupportedCharacter')
    else {
      const list = holders.get(id) ?? []
      list.push(r.id)
      holders.set(id, list)
    }
    for (const [part, ref] of Object.entries(r?.equipped ?? {})) {
      const rid = typeof ref === 'string' ? ref : ref?.id
      if (!parts.has(part) || typeof rid !== 'string' || !rid) continue
      if (!refs.has(rid)) refs.set(rid, new Set())
      refs.get(rid).add((id ? r.id : '?') + '/' + part)
    }
  }
  for (const r of roster) {
    const id = characterId(r?.id, chars)
    if (!id) continue
    if (holders.get(id).length !== 1) {
      note('duplicateHero')
      continue
    }
    const f = r.form
    if (!f || r.id !== f.characterId || !integer(f.characterEidolon, 0, 6)) {
      note('invalidForm')
      continue
    }
    if (boosted.has(id) && r.id === id) note('oldFormUsesCurrentKit')
    const ex = fribbelsRank(id, f.characterEx)
    if (ex.invalid) note('unsupportedEx')
    if (f.characterLevel !== 80) note('heroSetTo80')
    const deactivated = raw.scoringMetadataOverrides?.[r.id]?.traces?.deactivated
    const closed = new Set()
    if (deactivated != null && !Array.isArray(deactivated)) note('invalidTrace')
    if (Array.isArray(deactivated)) {
      const prefix = (r.id === id ? '' : '1') + id + '2'
      for (const token of deactivated) {
        const n = Number(typeof token === 'string' ? token.slice(-2) : 0)
        if (
          typeof token !== 'string' ||
          token !== prefix + String(n).padStart(2, '0') ||
          !integer(n, 1, 10)
        ) {
          note('invalidTrace')
          continue
        }
        // The legacy Welt's old ATK nodes do not map to the enhanced effect hit nodes.
        if (r.id === '1004' && [1, 3, 5, 7, 10].includes(n)) {
          note('obsoleteTrace')
          continue
        }
        closed.add(n)
      }
    }
    characters.push({
      charId: id,
      eidolon: f.characterEidolon,
      ...(ex.affinitive != null ? { affinitive: ex.affinitive } : {}),
      skillLevels: { basic: 6, skill: 10, ult: 10, talent: 10, ...specialTraces(chars.get(id).path) },
      ...(closed.size ? { inactiveTraces: [...closed].sort((a, b) => a - b) } : {}),
    })
    if (f.lightCone != null && f.lightCone !== '') {
      if (!cones.has(f.lightCone) || !integer(f.lightConeSuperimposition, 1, 5)) {
        note('invalidCone')
        continue
      }
      if (f.lightConeLevel !== 80) note('coneSetTo80')
      configuredCones[id] = { id: f.lightCone, superimposition: f.lightConeSuperimposition }
    }
  }
  for (const r of raw.relics) {
    if (!r) continue
    if (typeof r.id === 'string' && r.id) {
      idCounts.set(r.id, (idCounts.get(r.id) ?? 0) + 1)
      if (safeId(r.id)) reserved.add(r.id)
    }
    if (typeof r.equippedBy === 'string' && r.equippedBy && parts.has(r.part)) {
      const k = r.equippedBy + '/' + r.part
      slotCounts.set(k, (slotCounts.get(k) ?? 0) + 1)
    }
  }
  let ordinal = 0
  for (const r of raw.relics) {
    try {
      ok(r?.grade === 5, 'Редкость ниже 5★ или не указана')
      ok(integer(r.enhance, 0, 15), 'Некорректный уровень')
      ok(parts.has(r.part) && sets.has(r.set), 'Неизвестный слот или набор')
      ok(typeof r.id === 'string' && r.id.length, 'Нет номера реликвии')
      ok(idCounts.get(r.id) === 1, 'Повторный номер реликвии')
      const owned = r.equippedBy != null && r.equippedBy !== ''
      const owner = owned ? characterId(r.equippedBy, chars) : null
      const ref = refs.get(r.id)
      if (owned) {
        ok(owner, 'Недоступный владелец')
        ok(
          !holders.has(owner) || (holders.get(owner).length === 1 && holders.get(owner)[0] === r.equippedBy),
          'Конфликт версий персонажа',
        )
        ok(slotCounts.get(r.equippedBy + '/' + r.part) === 1, 'Повторный слот')
      }
      // Conflicts are quarantined. Do not make a disputed piece available for borrowing.
      ok(
        !ref || (owned && ref.size === 1 && ref.has(r.equippedBy + '/' + r.part)),
        'Конфликт назначения реликвии',
      )
      const main = properties.get(r.main?.stat)
      ok(main, 'Неизвестная основная характеристика')
      const { low, high, values, initial } = lineValues(r, main)
      let id = r.id
      if (!safeId(id) || /^(sim|hand)-/.test(id)) {
        do {
          id = 'frib_' + ++ordinal
        } while (reserved.has(id))
        reserved.add(id)
        note('itemRelabelled')
      }
      const item = {
        id,
        slot: parts.get(r.part),
        setId: sets.get(r.set),
        level: r.enhance,
        rarity: 5,
        owner,
        locked: true,
        main,
        subStats: low,
      }
      validatePiece(item, kinds)
      if (!canSee(main, r.main?.value, rawScale(main, mainValue(main, r.enhance)))) note('mainRecomputed')
      if (r.initialRolls != null && !initial.has(r.initialRolls)) note('initialRollsDisagree')
      if (r.previewSubstats?.length) note('ignoredPreview')
      if (high.spd !== low.spd) rows.push({ index: items.length, low: { ...low }, high, values })
      items.push(item)
    } catch (e) {
      add(dropped, e.message)
    }
  }
  const warnings = [
    'Это расчётные сборки Fribbels. Экипировка и эйдолоны могут отличаться от игровых.',
    'Уровни героев и конусов приняты за 80, навыки максимальны. Учитываем явно отключённые малые следы.',
    'Конусы закреплены за сборками. Данных о количестве копий нет.',
    'Блокировки неизвестны. Для передачи вещей включите заблокированные реликвии в подбор.',
  ]
  if (audit.oldFormUsesCurrentKit)
    warnings.push(
      'Для старых форм используем актуальные навыки 4.7. Героев с заменой · ' +
        audit.oldFormUsesCurrentKit +
        '.',
    )
  if (rows.length)
    warnings.push(
      'Скрытая дробная скорость · ' + rows.length + ' реликвий с несколькими возможными значениями.',
    )
  if (items.length !== raw.relics.length)
    warnings.push('Пропущено реликвий · ' + (raw.relics.length - items.length) + '.')
  return {
    items,
    characters,
    cones: [],
    skipped: raw.relics.length - items.length,
    warnings,
    ...(rows.length ? { speedBounds: { model: 'low', rows } } : {}),
    origin: 'fribbels',
    configuredCones,
    audit,
    dropped,
  }
}
