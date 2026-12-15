import { SLOTS } from '../shared/inventory.js'
import { hero, type Inventory, type Member, type Catalog, type Profile, type Piece } from './domain.ts'
import { scorePiece } from './scan.ts'
import { reconcile } from './ownership.ts'
import { coneKey, fitsGrowth, reserveCones, sameSource } from './loadouts.ts'
import { assignments, outfits, product, sequence, type Option } from './assignments.ts'

type Slot = Piece['slot']
export type PartyOptions = {
  players: number[]
  source: 'equipped' | 'inventory'
  slots: Slot[]
  sets: string[][]
  quality: string[]
  cones: boolean
  taken: boolean
  locked: boolean
  minLevel: number
  limit: number
}
export function partyDefaults(p: Profile): PartyOptions {
  const players = p.team.map((_, i) => i)
  const pieces = players.filter((i) => equipped(p.team[i]).length === 6)
  return {
    players: pieces.length >= 2 ? pieces : players,
    source: 'equipped',
    slots: pieces.length >= 2 ? ['head'] : [],
    sets: p.team.map(() => ['', '', '']),
    quality: p.team.map(() => 'crit'),
    cones: true,
    taken: false,
    locked: false,
    minLevel: 0,
    limit: 128,
  }
}
function equipped(m: Member) {
  return m.relics && 'items' in m.relics ? m.relics.items : []
}
export type PartyVariant = { team: Member[]; label: string }
function refreshCopies(p: Profile, inventory: Inventory) {
  const { claims } = reserveCones(p, inventory.cones)
  const team = p.team.slice()
  for (const [i, m] of team.entries()) {
    if (!m.lightcone) continue
    const copy = claims.get(m.charId)
    if (!copy || !fitsGrowth(m, copy)) return null
    if (!m.coneSource || !sameSource(m.coneSource, copy)) team[i] = { ...m, coneSource: copy }
  }
  return { ...p, team }
}
function permutations(c: Catalog, p: Profile, o: PartyOptions) {
  const { team } = p
  const all = o.players
  if (!o.cones) return [all]
  const choices = all.map((i) => {
    const m = team[i]
    if (!m.lightcone) return [i]
    const copy = m.coneSource
    if (copy?.locked && !o.locked) return [i]
    const path = c.lightcones.find((l) => l.id === m.lightcone!.id)?.path
    return all
      .filter((j) => j === i || (team[j].lightcone && hero(c, team[j].charId).path === path))
      .sort((a, b) => Number(b === i) - Number(a === i))
  })
  const unique = new Map<string, number[]>()
  for (const targets of product(choices)) {
    if (new Set(targets).size !== all.length) continue
    // Transform origin -> destination into destination -> origin. Swapping
    // two indistinguishable copies is never a second combat simulation.
    const from = all.map((i) => all[targets.indexOf(i)])
    const key = from.map((i) => (team[i].lightcone ? coneKey(team[i].lightcone!) : '')).join('/')
    const previous = unique.get(key)
    const moves = (order: number[]) => order.filter((i, k) => all[k] !== i).length
    if (!previous || moves(from) < moves(previous)) unique.set(key, from)
  }
  return [...unique.values()]
}

// A player's six-piece requirements give independent, disjoint classes for
// each slot. For 2+2 a third set is impossible. With a single two-piece
// requirement the two spare slots may belong to any other set.
function categories(
  c: Catalog,
  p: Profile,
  o: PartyOptions,
  i: number,
  pool: Piece[],
  holders: Map<string, number>,
) {
  const m = p.team[i]
  const counts = new Map<string, number>()
  for (const id of o.sets[i] ?? []) if (id) counts.set(id, (counts.get(id) ?? 0) + 2)
  const required = [...counts]
  const path = hero(c, m.charId)
  const quality = o.quality[i] ?? 'crit'
  const groups = SLOTS.map((slot, j) => {
    const bySet = new Map<string, Option[]>()
    for (const piece of pool) {
      if (piece.slot !== slot) continue
      const holder = holders.get(piece.id)
      const mine = holder === i
      if (!o.slots.includes(slot)) {
        if (!mine) continue
      } else {
        if (piece.level < o.minLevel) continue
        if (!mine) {
          if (piece.locked && !o.locked) continue
          if (
            o.source === 'inventory' &&
            !o.taken &&
            (holder != null || (piece.owner && piece.owner !== m.charId))
          )
            continue
        }
      }
      const type = counts.has(piece.setId) ? piece.setId : ''
      if (!type && (j < 4 ? o.sets[i]?.[0] && o.sets[i]?.[1] : o.sets[i]?.[2])) continue
      const group = bySet.get(type) ?? []
      group.push({
        piece,
        score:
          quality === 'equipped'
            ? piece.level + Number(mine) * 16
            : scorePiece(piece, c, path.element, quality),
      })
      bySet.set(type, group)
    }
    for (const group of bySet.values())
      group.sort(
        (a, b) =>
          b.score - a.score || Number(holders.get(b.piece.id) === i) - Number(holders.get(a.piece.id) === i),
      )
    return bySet
  })
  const layouts = [...product(groups.map((g) => [...g.keys()]))].filter((keys) =>
    required.every(([id, count]) => keys.filter((k) => k === id).length >= count),
  )
  return { groups, layouts }
}

function* plans(people: ReturnType<typeof categories>[]) {
  const make = (buckets: Option[][]) => sequence(assignments(buckets))
  const cache = SLOTS.map(() => new Map<string, ReturnType<typeof make>>())
  for (const layout of product(people.map((p) => p.layouts))) {
    const slots = SLOTS.map((_, j) => {
      const key = layout.map((pattern) => pattern[j]).join('/')
      let get = cache[j].get(key)
      if (!get) {
        get = make(people.map((m, k) => m.groups[j].get(layout[k][j])!))
        cache[j].set(key, get)
      }
      return get
    })
    yield slots
  }
}
function* keepCurrent(p: Profile, players: number[]) {
  yield players.map((i) => equipped(p.team[i]))
}

export function partySearch(c: Catalog, p: Profile, o: PartyOptions, inventory?: Inventory) {
  const variants: PartyVariant[] = []
  const result = { variants, truncated: false, error: '', coneCount: 0 }
  const fail = (error: string) => ({ ...result, error })
  const players = o.players
  if (players.length < 2 || new Set(players).size !== players.length || players.some((i) => !p.team[i]))
    return fail('Выберите от двух до четырёх разных героев.')
  if (!Number.isInteger(o.limit) || o.limit < 1 || o.limit > 1024)
    return fail('Допустимо до 1 024 вариантов.')
  if (o.source === 'inventory' && inventory?.configuredCones) o = { ...o, cones: false }
  if (!o.cones && !o.slots.length) return fail('Выберите слоты для обмена.')
  const fromFile = o.source === 'inventory'
  if (fromFile && !inventory) return fail('Загрузите файл инвентаря.')
  const bound = fromFile && inventory && o.cones ? refreshCopies(p, inventory) : p
  const cones = bound ? permutations(c, bound, o) : []
  result.coneCount = cones.length
  if (!bound || !cones.length)
    return fail('В файле не хватает надетых конусов. Снимите флажок обмена конусами или обновите отряд.')
  const worn = p.team.flatMap(equipped)
  const holders = new Map(p.team.flatMap((m, i) => equipped(m).map((x) => [x.id, i] as const)))
  const matched = fromFile && inventory ? reconcile(p, -1, inventory) : undefined
  if (matched?.conflicts.length && o.slots.length)
    return fail(
      'Некоторые вещи отряда не нашлись в файле. Обновите экипировку или выберите обмен только надетым.',
    )
  const snapshot = new Map(matched?.items.map((r) => [r.id, r]))
  const reserved = matched
    ? bound.team.map((m) => {
        const previous = equipped(m)
        if (!previous.length) return m
        const items = previous.map((x) => snapshot.get(x.id) ?? x)
        return items.every((x, i) => x.locked === previous[i].locked && x.owner === previous[i].owner)
          ? m
          : { ...m, relics: { items } }
      })
    : bound.team
  const pool = (matched?.items ?? worn).filter(
    (x) => !holders.has(x.id) || players.includes(holders.get(x.id)!),
  )
  // Pinned slots can contain a virtual drop or a manually edited piece
  // absent from the file. Keep it only on its current wearer.
  if (matched)
    for (const i of players)
      for (const item of equipped(reserved[i])) {
        if (!o.slots.includes(item.slot) && !snapshot.has(item.id)) pool.push(item)
      }
  const pieces = o.slots.length
    ? outfits(plans(players.map((i) => categories(c, p, o, i, pool, holders))))
    : keepCurrent(p, players)
  const current = p.team.map((m) => new Set(equipped(m).map((x) => x.id)))
  for (const rows of pieces) {
    const same = rows.every((items, k) => items.every((item) => current[players[k]].has(item.id)))
    for (const from of cones) {
      if (same && from.every((i, k) => i === players[k])) continue
      if (variants.length >= o.limit) return { ...result, truncated: true }
      const team = reserved.slice()
      for (const [k, i] of players.entries()) {
        const { lightcone, coneSource } = bound.team[from[k]]
        team[i] = {
          ...reserved[i],
          lightcone,
          coneSource,
          ...(o.slots.length ? { relics: { items: rows[k] } } : {}),
        }
      }
      variants.push({ team, label: 'Распределение ' + (variants.length + 1) })
    }
  }
  if (!variants.length)
    return fail(
      'Нет подходящих перестановок. Проверьте наличие шести реликвий у каждого участника, пути конусов и ограничения.',
    )
  return result
}
