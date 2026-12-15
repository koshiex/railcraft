// Level caps overlap at 20, 30, ... 70. A level alone cannot tell whether the
// ascension has happened there. A missing level in a Railcraft profile means 80.
export const caps = [20, 30, 40, 50, 60, 70, 80]
export const coneLevels = caps.flatMap((cap, ascension) => {
  const start = caps[ascension - 1] ?? 1
  return Array.from({ length: cap - start + 1 }, (_, i) => ({
    level: start + i,
    ascension,
    label: start + i + '/' + cap,
  }))
})

// HSR 4.7, AvatarConfigEnhanced, EnhancedID 1. These versions are
// selected by the combat handlers independently of Eidolons and EX ranks.
const updated = new Set(['1004', '1005', '1006', '1102', '1205', '1212', '1217', '1306', '1307', '1310'])
export function hasNovaflare(id) {
  return updated.has(String(id))
}

/** @typedef {{level?:number,ascension?:number}} Progression */
/** @returns {Progression|null} */
export function coneGrowth(level, ascension) {
  if (!Number.isInteger(level) || level < 1 || level > 80) return null
  const first = caps.findIndex((cap) => cap >= level)
  if (ascension === undefined) {
    if (caps[first] === level && level < 80) return null
    ascension = first
  }
  if (ascension !== first && !(level < 80 && caps[first] === level && ascension === first + 1)) return null
  return level === 80 ? {} : { level, ascension }
}

/** @param {Progression} cone */
export function coneLevel(cone) {
  return (cone.level ?? 80) + '/' + caps[cone.ascension ?? 6]
}

/** @param {{id:string,superimposition:number} & Progression} cone */
export function wornCone(cone, maxLevel = false) {
  const { id, superimposition, level, ascension } = cone
  return { id, superimposition, ...(maxLevel ? {} : coneGrowth(level ?? 80, ascension)) }
}

// In every light_cone_promotions table the step per level is 3/20 of the
// original base. Ascension changes the intercept. At 80/80 the total is 441/20.
const offsets = [20, 44, 76, 108, 140, 172, 204]
/** @param {Progression} cone */
export function coneScale(cone) {
  if (cone.level === undefined) return 1
  const tier = cone.ascension ?? caps.findIndex((cap) => cap >= cone.level)
  return (offsets[tier] + 3 * (cone.level - 1)) / 441
}

// The engine models all three major traces. Only the last ascension allows
// all of these passives and maximum base skill ranks.
export function finalAscension(level, ascension) {
  return (
    Number.isInteger(level) &&
    level >= 70 &&
    level <= 80 &&
    (ascension === 6 || (ascension === undefined && level > 70))
  )
}

// Each hero's final promotion has base=68 steps, hence 147 steps at 80.
export const heroScale = (level = 80) => (67 + level) / 147
export const traceLevel = (n) => (n === 10 ? 80 : n === 9 ? 75 : 1)

/** @param {number} level @param {number[]} closed */
export function inactiveAt(level, closed = []) {
  const locked = [9, 10].filter((n) => level < traceLevel(n))
  return [...new Set([...closed, ...locked])].sort((a, b) => a - b)
}

/** @returns {{memo?:number,memoTalent?:number,elation?:number}} */
export function specialTraces(path) {
  if (path === 'Memory') return { memo: 6, memoTalent: 6 }
  if (path === 'Elation') return { elation: 10 }
  return {}
}
export const traceCap = (key) => (['basic', 'memo', 'memoTalent'].includes(key) ? 6 : 10)
