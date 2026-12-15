import type { Piece, Profile, Inventory } from './domain'
import { SUB_STATS } from '../shared/inventory.js'

// A scanner UID can be the row number. Enka IDs use the current owner and
// slot. Neither is persistent across exports. Keep the profile and the wire
// data unchanged, but give matching items the IDs used by the current team.
export const pieceKey = (piece: Piece) =>
  JSON.stringify([
    piece.slot,
    piece.setId,
    piece.rarity,
    piece.level,
    piece.main,
    ...SUB_STATS.map((k) => piece.subStats[k]),
  ])
export function reconcile(
  p: Profile,
  slot: number,
  source: Piece[] | Pick<Inventory, 'items' | 'speedBounds'>,
) {
  const { items, speedBounds: bounds } = Array.isArray(source)
    ? { items: source, speedBounds: undefined }
    : source
  const worn = p.team.flatMap((m, i) =>
    m.relics && 'items' in m.relics
      ? m.relics.items.map((piece) => ({ piece, hero: m.charId, other: i !== slot }))
      : [],
  )
  const occupied = new Set(worn.filter((x) => x.other).map((x) => x.piece.id))
  if (!worn.length) return { items, occupied, conflicts: [] as string[], remapped: false, retained: 0 }
  const byStats = new Map<string, Piece[]>()
  function index(item: Piece, key: string) {
    const rows = byStats.get(key)
    if (rows) rows.push(item)
    else byStats.set(key, [item])
  }
  for (const item of items) index(item, pieceKey(item))
  // A display value can represent several *legal* roll histories. A change
  // of projection does not create another copy of the item. Prefer exact
  // readings when other evidence (owner, lock and ID) is equal.
  for (const row of bounds?.rows ?? []) {
    const item = items[row.index]
    if (!item) continue
    const key = pieceKey(item)
    for (const subStats of row.values) {
      const compatible = pieceKey({ ...item, subStats })
      if (key !== compatible) index(item, compatible)
    }
  }
  const aliases = new Map<Piece, Piece>()
  // Virtual pieces are not inventory items. A teammate's exact match
  // takes priority over a slot the user is about to replace.
  const pending = worn.filter((x) => x.piece.owner || !/^(hand|sim)-/.test(x.piece.id))
  const found = new Set<string>()
  const taken = new Set(worn.map((x) => x.piece.id))
  for (const other of [true, false]) {
    for (const by of ['same', 'owner', 'id', 'moved', 'free', 'any']) {
      for (const x of pending) {
        if (x.other !== other || found.has(x.piece.id)) continue
        const candidates = byStats.get(pieceKey(x.piece))
        const match = candidates?.find(
          (item) =>
            !aliases.has(item) &&
            (by === 'same'
              ? item.id === x.piece.id && item.owner === x.piece.owner && item.locked === x.piece.locked
              : by === 'id'
                ? item.id === x.piece.id
                : by === 'owner'
                  ? item.owner === x.piece.owner && item.locked === x.piece.locked
                  : by === 'moved'
                    ? !!x.piece.owner && !!item.owner && taken.has(item.id)
                    : by === 'free'
                      ? !item.owner && !item.locked
                      : true),
        )
        if (match) {
          aliases.set(match, x.piece)
          found.add(x.piece.id)
        }
      }
    }
  }
  // In a mixed file, a confirmed item and an uncertain one can share a
  // candidate reading. Move an existing reservation only if an alternative
  // exists, to keep the copies one-to-one even when their IDs shifted.
  if (bounds && found.size < pending.length) {
    function reserve(piece: Piece, visited: Set<Piece>): boolean {
      for (const item of byStats.get(pieceKey(piece)) ?? []) {
        if (visited.has(item)) continue
        visited.add(item)
        const previous = aliases.get(item)
        if (!previous || reserve(previous, visited)) {
          aliases.set(item, piece)
          return true
        }
      }
      return false
    }
    for (const x of pending) if (!found.has(x.piece.id) && reserve(x.piece, new Set())) found.add(x.piece.id)
  }
  const conflicts = [...new Set(pending.filter((x) => x.other && !found.has(x.piece.id)).map((x) => x.hero))]
  const used = new Set([...items.map((item) => item.id), ...worn.map((x) => x.piece.id)])
  let seq = 0,
    retained = 0,
    remapped = false
  const next = items.map((item) => {
    const previous = aliases.get(item)
    let id = previous?.id
    if (previous && pieceKey(previous) !== pieceKey(item)) {
      retained++
      item = { ...item, subStats: previous.subStats }
    }
    if (id === undefined && taken.has(item.id)) {
      do {
        id = 'scan_' + ++seq
      } while (used.has(id))
      used.add(id)
    }
    if (id === undefined || id === item.id) return item
    remapped = true
    return { ...item, id }
  })
  return { items: remapped || retained ? next : items, occupied, conflicts, remapped, retained }
}
