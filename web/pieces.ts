import {
  MAINS,
  SLOTS,
  SUB_STATS,
  subValue,
  validatePiece,
  setKinds,
  lineCounts,
  rollTotals,
} from '../shared/inventory.js'
import { type Piece, type Catalog, type Member, type Profile, hero, flat } from './domain.ts'
import { slotKind } from './farming.ts'
export { rollTotals }

export function rollMenu(key: string, current?: number) {
  const values = new Set<number>()
  for (let n = 1; n <= 6; n++) for (let step = 0; step <= 2 * n; step++) values.add(subValue(key, n, step))
  // A recognized OCR integer can be between legal exact SPD values.
  if (current !== undefined && lineCounts(key, current).length) values.add(current)
  return [...values]
    .sort((a, b) => a - b)
    .map((value) => ({
      value,
      visible: flat(key) ? Math.floor(value) : Math.floor(value * 1000 + 1e-7) / 10,
      counts: lineCounts(key, value),
    }))
}
export function issue(item: Piece, c: Catalog) {
  try {
    validatePiece(item, setKinds(c))
  } catch (e) {
    return (e as Error).message
  }
}
function fillKeys(keys: string[], main: string, count: number) {
  return [...new Set([...keys, ...SUB_STATS])].filter((k) => k !== main).slice(0, count)
}
export function resetLines(item: Piece, start: 3 | 4) {
  const total = start + Math.floor(item.level / 3)
  const keys = fillKeys(Object.keys(item.subStats), item.main, Math.min(total, 4))
  const subStats = Object.fromEntries(
    keys.map((k, i) => {
      const n = Math.floor(total / keys.length) + Number(i < total % keys.length)
      return [k, subValue(k, n, n)]
    }),
  )
  return { ...item, subStats }
}
export function changeLevel(item: Piece, level: number) {
  const keys = Object.keys(item.subStats)
  if (level >= 3 && keys.length === 3) {
    const fourth = fillKeys(keys, item.main, 4)[3]
    return { ...item, level, subStats: { ...item.subStats, [fourth]: subValue(fourth, 1, 1) } }
  }
  return { ...item, level }
}
export function changeLine(item: Piece, index: number, key: string) {
  const entries = Object.entries(item.subStats)
  const [old, value] = entries[index]
  if (key === old || key === item.main || key in item.subStats || !SUB_STATS.includes(key)) return item
  // If two counts fit the original value, prefer one that keeps the item legal.
  let result = item
  const min = 3 + Math.floor(item.level / 3)
  for (const n of lineCounts(old, value)) {
    const replacement: [string, number] = [key, subValue(key, n, n)]
    result = { ...item, subStats: Object.fromEntries(entries.with(index, replacement)) }
    if (rollTotals(result).some((t) => t === min || t === min + 1)) break
  }
  return result
}
export function changeMain(item: Piece, main: string) {
  if (!MAINS[item.slot].includes(main)) return item
  const keys = Object.keys(item.subStats)
  const i = keys.indexOf(main)
  if (i === -1) return { ...item, main }
  const replacement = SUB_STATS.includes(item.main) ? item.main : SUB_STATS.find((k) => !keys.includes(k))!
  return changeLine({ ...item, main }, i, replacement)
}

// Identical edited pieces keep the same ID across an export and reload. A
// changed item can never masquerade as the physical piece it came from.
function manual(item: Piece, charId: string, used: Set<string>) {
  const lines = Object.entries(item.subStats)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => SUB_STATS.indexOf(k).toString(36) + Math.round(v * 1e6).toString(36))
    .join('_')
  const prefix = [
    'hand',
    charId,
    item.slot,
    item.setId,
    item.level,
    MAINS[item.slot].indexOf(item.main),
    lines,
  ].join('-')
  let id = prefix
  for (let i = 1; used.has(id); i++) id = prefix + '-' + i
  return { ...item, id, locked: false, owner: null }
}
export function draftItems(c: Catalog, m: Member): Piece[] {
  const rel = m.relics ?? hero(c, m.charId).member.relics!
  if ('items' in rel) return structuredClone(rel.items)
  const priority = Object.entries(rel.subStats)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k)
  return SLOTS.map((slot, i) => {
    const sets = c.relics.filter((x) => x.kind === slotKind(slot))
    const setId =
      i < 4 ? (rel.pair?.[Math.floor(i / 2)] ?? rel.set4 ?? sets[i].id) : (rel.set2 ?? sets[i - 4].id)
    const main = slot === 'head' ? 'hp' : slot === 'hands' ? 'atk' : rel.mainStats[slot]
    const subStats = Object.fromEntries(fillKeys(priority, main, 4).map((k) => [k, 0]))
    const item: Piece = {
      id: 'draft',
      level: 15,
      slot,
      setId,
      main,
      subStats,
      rarity: 5,
      locked: false,
      owner: null,
    }
    return manual(resetLines(item, 3), m.charId, new Set())
  })
}
function same(old: Piece, item: Piece) {
  return (
    old.id === item.id &&
    old.slot === item.slot &&
    old.owner === item.owner &&
    old.locked === item.locked &&
    old.setId === item.setId &&
    old.level === item.level &&
    old.main === item.main &&
    Object.keys(old.subStats).length === Object.keys(item.subStats).length &&
    Object.entries(old.subStats).every(([k, v]) => item.subStats[k] === v)
  )
}
export function finalItems(
  p: Profile,
  slot: number,
  m: Member,
  items: Piece[],
  available?: ReadonlyMap<string, Piece>,
) {
  const original = m.relics && 'items' in m.relics ? m.relics.items : []
  const used = new Set(
    p.team.flatMap((t, i) =>
      i !== slot && t.relics && 'items' in t.relics ? t.relics.items.map((x) => x.id) : [],
    ),
  )
  for (const x of original) used.add(x.id)
  for (const item of items) if (available?.has(item.id)) used.add(item.id)
  return items.map((item) => {
    // Reopening an old profile must not rewrite untouched owners or locks.
    // Equal rolls alone cannot identify an explicitly selected copy either.
    const old = original.find((x) => x.slot === item.slot)
    if (old && same(old, item)) return old
    const source = available?.get(item.id)
    return source && same(source, item) ? source : manual(item, m.charId, used)
  })
}
