import { identity } from '../shared/schema.js'
import { floorStages, type Half, type Settings } from './floor.ts'
import type { Catalog, Preset } from './domain'
import type { AccountHero, AccountStock, Allocation } from './account-inventory'

export type Lineup = { key: string; team: AccountHero[]; demand: number[]; rating: number }
const id = (m: AccountHero) => m.char.id
const key = (team: AccountHero[]) => team.map(id).sort().join('-')
type Assign = Allocation['assign']

// Coefficient of x^4 y^4 in a product over playable identities. A character
// with several Paths can contribute one form on one side, never two slots.
// This count is BEFORE competing for the same piece of spare equipment.
export function lineupCount(heroes: AccountHero[], assign: Assign) {
  const forced = Object.keys(assign).filter((k) => assign[k] !== 'skip')
  if (forced.some((k) => !heroes.some((t) => t.possible && id(t) === k))) return 0
  const pinned = new Set(forced.map(identity))
  if (pinned.size !== forced.length) return 0
  const available = new Map<string, number>()
  for (const h of heroes) {
    if (h.possible && !pinned.has(h.unit)) available.set(h.unit, (available.get(h.unit) ?? 0) + 1)
  }
  const left = forced.filter((k) => assign[k] === 1).length
  const right = forced.length - left
  if (left > 4 || right > 4) return 0
  const counts = Array.from({ length: 5 }, () => Array<number>(5).fill(0))
  counts[left][right] = 1
  for (const forms of available.values()) {
    for (let i = 4; i >= 0; i--)
      for (let j = 4; j >= 0; j--) {
        if (i > 0) counts[i][j] += forms * counts[i - 1][j]
        if (j > 0) counts[i][j] += forms * counts[i][j - 1]
      }
  }
  return counts[4][4]
}

export function compatible(a: Lineup, b: Lineup, limits: number[]) {
  return (
    !a.team.some((t) => b.team.some((v) => v.unit === t.unit)) &&
    a.demand.every((n, i) => n + b.demand[i] <= limits[i])
  )
}

const order = (a: AccountHero, b: AccountHero) => b.strength - a.strength || id(a).localeCompare(id(b))
// Establish feasibility across all eight slots before using any team
// heuristic. Six remaining item counts are sufficient state: every
// unreserved relic can go on any hero in its slot and cones are optional.
export function feasibleEight(stock: AccountStock, assign: Assign) {
  const fixed = stock.heroes.filter((h) => assign[id(h)] === 1 || assign[id(h)] === 2)
  const pinned = new Set(fixed.map((t) => t.unit))
  if (pinned.size !== fixed.length || fixed.length > 8 || fixed.some((t) => !t.possible)) return
  const left = stock.limits.map((n, i) => n - fixed.reduce((sum, t) => sum + t.demand[i], 0))
  if (left.some((n) => n < 0)) return
  const groups = new Map<string, AccountHero[]>()
  const cost = (h: AccountHero) => h.demand.reduce((s, n) => s + n, 0)
  const candidates = stock.heroes
    .filter((h) => h.possible && !pinned.has(h.unit))
    .sort((a, b) => cost(a) - cost(b) || order(a, b))
  for (const h of candidates) {
    const alternatives = groups.get(h.unit) ?? []
    // For feasibility alone, another form with the same or lower demand
    // dominates this one. The main search still considers all forms.
    if (!alternatives.some((t) => t.demand.every((d, i) => d <= h.demand[i]))) alternatives.push(h)
    groups.set(h.unit, alternatives)
  }
  const units = [...groups.values()]
  const noCost: number[][] = []
  noCost[units.length] = left.map(() => 0)
  for (let i = units.length - 1; i >= 0; i--)
    noCost[i] = noCost[i + 1].map((n, k) => n + Number(units[i].some((t) => !t.demand[k])))
  const impossible = new Set<string>()
  function fill(i: number, remaining: number, quota: number[]): AccountHero[] | undefined {
    if (!remaining) return []
    if (units.length - i < remaining || quota.some((n, j) => n + noCost[i][j] < remaining)) return
    const k = i + '|' + remaining + '|' + quota.map((n) => Math.min(n, remaining)).join('')
    if (impossible.has(k)) return
    for (const h of units[i]) {
      const next = quota.map((n, j) => n - h.demand[j])
      if (next.some((n) => n < 0)) continue
      const rest = fill(i + 1, remaining - 1, next)
      if (rest) return [h, ...rest]
    }
    const rest = fill(i + 1, remaining, quota)
    if (!rest) impossible.add(k)
    return rest
  }
  const others = fill(0, 8 - fixed.length, left)
  if (others) return [...fixed, ...others]
}

export function generateLineups(
  c: Catalog,
  stock: AccountStock,
  presets: Preset[],
  s: Settings,
  assign: Assign,
  half: Half,
  baseline: AccountHero[] = [],
) {
  const pinned = stock.heroes.filter((h) => assign[id(h)] === half)
  const other = stock.heroes.filter((h) => assign[id(h)] === (half === 1 ? 2 : 1))
  const reserved = new Set([...pinned, ...other].map((m) => m.unit))
  const pool = stock.heroes.filter((t) => t.possible && !reserved.has(t.unit)).sort(order)
  const valid = [...pinned, ...pool]
  const byId = new Map(valid.map((t) => [id(t), t]))
  const limits = stock.limits.map((v, i) => v - other.reduce((n, t) => n + t.demand[i], 0))
  const start = 2 * (half - 1)
  const focus = floorStages(s.floor, c.stages)
    .slice(start, start + 2)
    .map((wave, i) => wave.positions[s.focus[start + i]].foe)
  const power = new Map(
    valid.map((h) => {
      const weak = focus.reduce((v, f, i) => v + (f.weak.includes(h.char.element) ? 1 + i * 0.5 : 0), 0)
      return [h, h.strength * (h.role === 'damage' ? 1 : 0.8) + weak * (h.role === 'damage' ? 1.7 : 0.45)]
    }),
  )
  const neighbors = new Map(valid.map((h) => [h, new Set<AccountHero>()]))
  const seeds: AccountHero[][] = []
  for (const p of presets) {
    if (p.training) continue
    const members = p.profile.team.flatMap((t) => {
      const row =
        byId.get(t.charId) ??
        (identity(t.charId) === 'trailblazer'
          ? valid.find(
              (a) =>
                a.unit === 'trailblazer' && a.char.path === c.characters.find((x) => x.id === t.charId)?.path,
            )
          : undefined)
      return row ? [row] : []
    })
    for (const a of members) for (const b of members) if (a !== b) neighbors.get(a)!.add(b)
    if (members.length === 4 && pinned.every((h) => members.includes(h))) seeds.push(members)
  }
  function rating(team: AccountHero[]) {
    let sustain = 0,
      damage = 0,
      score = 0
    for (let i = 0; i < team.length; i++) {
      const h = team[i]
      score += power.get(h)!
      if (h.role === 'damage') damage++
      if (h.role === 'sustain') sustain++
      for (let j = 0; j < i; j++) if (neighbors.get(h)?.has(team[j])) score += 1.75
    }
    const support = team.length - sustain - damage
    return (
      score +
      Math.min(damage, 1) * 8 +
      Math.min(support, 1) * 4 +
      (s.attacks && sustain ? 6 : 0) -
      Math.max(sustain - 1, 0) * 3 -
      Math.max(damage - 2, 0) * 1.5
    )
  }
  const found = new Map<string, Lineup>()
  const demand = (team: AccountHero[]) => limits.map((_, i) => team.reduce((n, t) => n + t.demand[i], 0))
  const fits = (cost: number[]) => cost.every((n, i) => n <= limits[i])
  function add(team: AccountHero[]) {
    const k = key(team)
    if (found.has(k) || new Set(team.map((t) => t.unit)).size !== 4) return
    const cost = demand(team)
    if (!fits(cost)) return
    // One reproducible formation per composition. Only the simulator
    // decides who acts first and who receives amplification.
    const priority = { damage: 0, support: 1, sustain: 2 }
    const sorted = team.toSorted((a, b) => priority[a.role] - priority[b.role] || order(a, b))
    found.set(k, { key: k, team: sorted, rating: rating(team), demand: cost })
  }
  const compare = (a: Lineup, b: Lineup) => b.rating - a.rating || a.key.localeCompare(b.key)
  for (const team of seeds) add(team)
  function enumerate(source: AccountHero[], team: AccountHero[], index: number) {
    if (team.length === 4) return add(team)
    for (let i = index; i <= source.length - (4 - team.length); i++) {
      const h = source[i]
      if (!team.some((t) => t.unit === h.unit)) enumerate(source, [...team, h], i + 1)
    }
  }
  if (pool.length <= 14 || pinned.length >= 3) {
    enumerate(pool, pinned, 0)
  } else {
    enumerate(
      baseline.filter((h) => !reserved.has(h.unit)),
      pinned,
      0,
    )
    // Anchor every eligible hero. Vary the strongest partners so a very
    // popular support can't monopolize both halves of the shortlist.
    for (const anchor of pool) {
      let partial = [[...pinned, anchor]]
      while (partial.length && partial[0].length < 4) {
        const next = new Map<string, Lineup>()
        for (const team of partial)
          for (const h of pool) {
            if (team.some((x) => x.unit === h.unit)) continue
            const extended = [...team, h],
              k = key(extended)
            if (next.has(k)) continue
            const cost = demand(extended)
            if (fits(cost)) next.set(k, { key: k, team: extended, rating: rating(extended), demand: cost })
          }
        partial = [...next.values()]
          .sort(compare)
          .slice(0, 4)
          .map((t) => t.team)
      }
      for (const team of partial) add(team)
    }
  }
  const list = [...found.values()].sort(compare)
  // Fill the complement of a strong side even when all high-scoring teams
  // would otherwise contain the same character.
  if (pool.length > 14 && pinned.length < 3) {
    const opposite = list.slice(0, 24)
    for (const avoid of opposite) {
      const team = pinned.slice()
      while (team.length < 4) {
        let best: AccountHero | undefined,
          score = -Infinity
        for (const h of pool) {
          if (avoid.team.some((t) => t.unit === h.unit) || team.some((t) => t.unit === h.unit)) continue
          const trial = [...team, h]
          if (!fits(demand(trial))) continue
          const rank = rating(trial)
          if (rank > score) {
            best = h
            score = rank
          }
        }
        if (!best) break
        team.push(best)
      }
      if (team.length === 4) add(team)
    }
  }
  return [...found.values()].sort(compare)
}
