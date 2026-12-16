import { SLOTS } from '../shared/affixes.js'
import { identity } from '../shared/schema.js'
import { wornCone } from '../shared/progression.js'
import {
  fromInventory,
  hero,
  type Catalog,
  type Character,
  type Inventory,
  type Member,
  type Piece,
} from './domain.ts'
import { roleOf, type Role } from './roles.ts'

export type GearMode = 'worn' | 'spares' | 'borrow'
export type Allocation = { gear: GearMode; assign: Record<string, 1 | 2 | 'skip'> }
type Cone = Inventory['cones'][number]
type Slot = Piece['slot']
type Owned = Pick<Piece, 'owner' | 'locked'>
export type AccountHero = {
  char: Character
  member: Member
  unit: string
  role: Role
  missing: Slot[]
  possible: boolean
  demand: number[]
  strength: number
}
export const piecesOf = (m: Member) => (m.relics && 'items' in m.relics ? m.relics.items : [])

// An anonymous spare has no owner to reserve. Give each row a local identity
// within this snapshot, separate from any ID supplied by the scanner.
function identify(cones: Cone[]) {
  const used = new Set(cones.map((t) => t.copyId))
  let i = 0
  return cones.map((t) => {
    if (t.copyId || t.owner) return t
    let copyId
    do {
      copyId = 'rc_copy_' + ++i
    } while (used.has(copyId))
    used.add(copyId)
    return { ...t, copyId }
  })
}

export function accountInventory(c: Catalog, file: Inventory, { gear, assign }: Allocation) {
  const allowed = (item: Owned) =>
    gear !== 'worn' && !item.locked && (!item.owner || (gear === 'borrow' && assign[item.owner] !== 'skip'))
  const supplies = file.items.filter(allowed)
  const limits = SLOTS.map((slot) => supplies.filter((t) => t.slot === slot).length)
  const cones = identify(file.cones).filter((t) => !t.ambiguous && allowed(t))
  const heroes: AccountHero[] = []
  // Fribbels stores intended builds, not an inventory of physical cones.
  const actual = { ...file, configuredCones: undefined }
  for (const row of file.characters) {
    const char = hero(c, row.charId)
    const member = fromInventory(actual, c, char.member)
    const worn = piecesOf(member)
    const missing = SLOTS.filter((slot) => !worn.some((t) => t.slot === slot))
    // A worn, transferable piece is part of the counted supply, but its
    // wearer still needs it. Never count it twice when joining two sides.
    const demand = SLOTS.map((slot) => {
      const own = worn.find((t) => t.slot === slot)
      return Number(!own || allowed(own))
    })
    const possible = assign[char.id] !== 'skip' && demand.every((n, i) => n <= limits[i])
    const skills = Object.values(member.skillLevels).reduce((a, b) => a + b, 0)
    const strength =
      ((member.level ?? 80) - 70) / 10 +
      member.eidolon * 0.22 +
      skills / 40 +
      (member.lightcone ? (member.lightcone.level ?? 80) / 80 : 0) +
      worn.reduce((n, t) => n + t.level, 0) / 45
    heroes.push({
      member,
      char,
      unit: identity(char.id),
      role: roleOf(char),
      missing,
      possible,
      demand,
      strength,
    })
  }
  return { heroes, limits, supplies, cones, gear }
}

export type AccountStock = ReturnType<typeof accountInventory>
export type GearMove = { to: string; from: string | null; piece?: Piece; cone?: Cone }
export function accountMoves(team: Member[]) {
  const moves: GearMove[] = []
  for (const m of team) {
    const to = m.charId
    const cone = m.coneSource
    if (cone && cone.owner !== to) moves.push({ to, from: cone.owner, cone })
    for (const piece of piecesOf(m)) if (piece.owner !== to) moves.push({ to, from: piece.owner, piece })
  }
  return moves
}

// Preferences only order trials. Default gear is never copied into a profile.
function pieceScore(c: Catalog, char: Character, t: Piece) {
  const r = char.member.relics
  if (!r || !('mainStats' in r)) return t.level
  const main = t.slot === 'head' || t.slot === 'hands' || r.mainStats[t.slot] === t.main
  const set = r.set2 === t.setId || r.set4 === t.setId || !!r.pair?.includes(t.setId)
  let value = t.level * 0.55 + Number(main) * (4 + t.level * 0.4) + Number(set) * 2.5
  for (const [stat, weight] of Object.entries(r.subStats)) {
    const rolls = (t.subStats[stat] || 0) / (c.rolls[stat] || 1)
    value += rolls * Math.min(1.3, weight / 5)
  }
  return value
}
const coneKey = (t: Cone) => (t.owner ? 'owner:' + t.owner : 'row:' + t.copyId!)
// An Aha signature taken off its owner has a different team-wide effect.
function coneVariant(t: Cone) {
  return [
    t.id,
    t.superimposition,
    t.level ?? 80,
    t.ascension ?? 6,
    t.id === '23065' && t.owner === '1511',
  ].join(':')
}
const copy = (t?: Cone) => ({ lightcone: t ? wornCone(t) : null, coneSource: t })
const swapPiece = (m: Member, t: Piece): Member => ({
  ...m,
  relics: { items: piecesOf(m).map((x) => (x.slot === t.slot ? t : x)) },
})

export function accountOutfits(c: Catalog, stock: AccountStock) {
  const bySlot = new Map(SLOTS.map((slot) => [slot, stock.supplies.filter((t) => t.slot === slot)]))
  const byCone = new Map(c.lightcones.map((l) => [l.id, l]))
  const coneScore = (char: Character, t: Cone) => {
    const model = byCone.get(t.id)!
    return (
      (t.level ?? 80) * 0.22 +
      model.rarity * 2 +
      t.superimposition +
      Number(char.member.lightcone?.id === t.id) * 4 +
      (model.path === char.path ? 8 : 0)
    )
  }
  function list<T>(items: T[], score: (t: T) => number) {
    return items.map((t) => ({ t, score: score(t) })).sort((a, b) => b.score - a.score)
  }
  const pieces = new Map<string, ReturnType<typeof list<Piece>>>()
  function relics(char: Character, slot: Slot) {
    const key = char.id + slot
    if (!pieces.has(key))
      pieces.set(
        key,
        list(bySlot.get(slot)!, (t) => pieceScore(c, char, t)),
      )
    return pieces.get(key)!
  }
  const copies = new Map<string, ReturnType<typeof list<Cone>>>()
  function cones(char: Character) {
    if (!copies.has(char.id))
      copies.set(
        char.id,
        list(
          stock.cones.filter((t) => byCone.get(t.id)?.path === char.path),
          (t) => coneScore(char, t),
        ),
      )
    return copies.get(char.id)!
  }
  function available(team: Member[]) {
    // The stock already enforces lock, exclusion and transfer policy.
    // Reserve by current use, so an item freed in a previous round can move.
    const used = new Set(team.flatMap((m) => piecesOf(m).map((t) => t.id)))
    const taken = new Set(team.flatMap((m) => (m.coneSource ? [coneKey(m.coneSource)] : [])))
    return {
      piece: (t: Piece) => !used.has(t.id),
      cone: (t: Cone) => !taken.has(coneKey(t)),
      used,
      taken,
    }
  }
  function dress(rows: AccountHero[]): Member[] | undefined {
    const team = rows.map((t) => t.member)
    if (!stock.supplies.length && !stock.cones.length)
      return rows.some((t) => t.missing.length) ? undefined : team
    const free = available(team)
    // Allocation order is independent of node orientation and slot order.
    const order = rows.toSorted((a, b) => b.strength - a.strength || a.char.id.localeCompare(b.char.id))
    for (const row of order) {
      const { member: m, char, missing } = row
      let next = m
      if (missing.length) {
        const items = piecesOf(m).slice()
        for (const slot of missing) {
          const item = relics(char, slot).find((x) => free.piece(x.t))?.t
          if (!item) return
          free.used.add(item.id)
          items.push(item)
        }
        next = {
          ...m,
          relics: { items: items.sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)) },
        }
      }
      if (!m.lightcone && stock.cones.length) {
        const spare = cones(char).find((x) => free.cone(x.t))?.t
        if (spare) {
          next = { ...next, ...copy(spare) }
          free.taken.add(coneKey(spare))
        }
      }
      team[rows.indexOf(row)] = next
    }
    return team
  }
  const movableCones = new Set(stock.cones.map(coneKey))
  const movablePieces = new Set(stock.supplies.map((t) => t.id))
  function variations(team: Member[]) {
    if (stock.gear === 'worn') return []
    type Trial = { gain: number; team: Member[]; kind?: 'cone' | 'two' | 'four' | 'planar' }
    const changes: Trial[] = []
    const transfers: Member[][] = []
    const free = available(team)
    const overall = team.slice()
    for (const [i, m] of team.entries()) {
      const char = hero(c, m.charId)
      if (!m.coneSource?.locked) {
        const current = m.coneSource ? coneScore(char, m.coneSource) : 0
        const tried = new Set<string>()
        if (m.coneSource) tried.add(coneVariant(m.coneSource))
        const max = tried.size + 2
        for (const { t, score } of cones(char)) {
          if (!free.cone(t)) continue
          const model = coneVariant(t)
          if (tried.has(model)) continue
          tried.add(model)
          changes.push({ kind: 'cone', gain: score - current, team: team.with(i, { ...m, ...copy(t) }) })
          if (tried.size >= max) break
        }
      }
      const starting = piecesOf(m)
      const grouped = new Map<string, { item: Piece; gain: number }[]>()
      let outfit = m,
        gain = 0
      for (const old of starting) {
        if (old.locked) continue
        const current = pieceScore(c, char, old)
        const seen = new Set<string>()
        for (const option of relics(char, old.slot)) {
          const item = option.t
          if (seen.has(item.setId) || !free.piece(item)) continue
          const delta = option.score - current
          if (!seen.size) {
            changes.push({ gain: delta, team: team.with(i, swapPiece(m, item)) })
            if (delta > 0) {
              outfit = swapPiece(outfit, item)
              gain += delta
            }
          }
          seen.add(item.setId)
          if (old.setId === item.setId) continue
          const group = grouped.get(item.setId) ?? []
          group.push({ item, gain: delta })
          grouped.set(item.setId, group)
        }
      }
      if (outfit !== m) changes.push({ gain, team: team.with(i, outfit) })
      // Crossing a set threshold can win even when each of the intermediate
      // single-slot substitutions loses. Test the completed outfit directly.
      for (const [id, options] of grouped) {
        const have = starting.filter((t) => t.setId === id).length
        const planar = ['sphere', 'rope'].includes(options[0].item.slot)
        options.sort((a, b) => b.gain - a.gain)
        for (const size of planar ? [2] : [2, 4]) {
          const need = size - have
          if (need <= 0 || need > options.length) continue
          const picks = options.slice(0, need)
          const candidate = picks.reduce((m, t) => swapPiece(m, t.item), m)
          changes.push({
            kind: planar ? 'planar' : size === 4 ? 'four' : 'two',
            gain: picks.reduce((n, t) => n + t.gain, 0),
            team: team.with(i, candidate),
          })
        }
      }
      // A scarce spare belongs to the snapshot, not the hero who got
      // first pick. Try both holders even if the heuristic score is tied.
      for (let j = i + 1; j < team.length; j++) {
        const b = team[j],
          other = hero(c, b.charId)
        const x = m.coneSource,
          y = b.coneSource
        if (
          (x || y) &&
          (!x || (movableCones.has(coneKey(x)) && byCone.get(x.id)?.path === other.path)) &&
          (!y || (movableCones.has(coneKey(y)) && byCone.get(y.id)?.path === char.path))
        ) {
          const swapped = team.with(i, { ...m, ...copy(y) }).with(j, { ...b, ...copy(x) })
          if (!x || !y) transfers.push(swapped)
          else if (coneVariant(x) !== coneVariant(y)) {
            const gain = coneScore(char, y) + coneScore(other, x) - coneScore(char, x) - coneScore(other, y)
            changes.push({ gain, kind: 'cone', team: swapped })
          }
        }
        for (const a of piecesOf(m)) {
          if (!movablePieces.has(a.id)) continue
          const z = piecesOf(b).find((x) => x.slot === a.slot)!
          if (!movablePieces.has(z.id)) continue
          const gain =
            pieceScore(c, char, z) +
            pieceScore(c, other, a) -
            pieceScore(c, char, a) -
            pieceScore(c, other, z)
          if (gain > 0.01)
            changes.push({ gain, team: team.with(i, swapPiece(m, z)).with(j, swapPiece(b, a)) })
        }
      }
    }
    // A joint trial can combine gains on different heroes. Keep physical IDs
    // unique at every step, even if the same free piece tops multiple lists.
    changes.sort((a, b) => b.gain - a.gain)
    const updated = new Set<number>()
    for (const { team: next, gain } of changes) {
      if (gain <= 0) break
      const indices = next.flatMap((m, i) => (m !== team[i] ? [i] : []))
      if (indices.some((i) => updated.has(i))) continue
      const joined = overall.map((m, i) => (indices.includes(i) ? next[i] : m))
      const reserved = available(joined)
      if (reserved.used.size !== 48 || reserved.taken.size !== joined.filter((m) => m.coneSource).length)
        continue
      for (const i of indices) {
        updated.add(i)
        overall[i] = next[i]
      }
    }
    // Reserve space for distinct types of change within a short search.
    const first = new Map<Trial['kind'], Trial>()
    for (const t of changes) if (t.kind && !first.has(t.kind)) first.set(t.kind, t)
    return [
      overall,
      ...transfers.slice(0, 1),
      ...Array.from(first.values(), (t) => t.team),
      ...transfers.slice(1),
      ...changes.filter((t) => first.get(t.kind) !== t).map((t) => t.team),
    ]
  }
  return { dress, variations }
}
