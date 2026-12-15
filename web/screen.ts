import type { Piece } from './domain.ts'
import type { Variant } from './loadouts.ts'
import type { scanCandidates } from './scan.ts'
import {
  metrics,
  itemStats,
  added,
  meets,
  projectSheet,
  epsilon,
  type Bag,
  type Bases,
  type Goals,
} from './sheets.ts'

export type Limits = { minimum: Goals; maximum: Goals }
type Search = ReturnType<typeof scanCandidates>
type Pool = Search['pool']
type Choice = { items: Piece[]; score: number; rank: number; cones: number[] }
export type Screened = {
  rows: Choice[]
  checked: number
  passed: number
  visits: number
  incomplete: boolean
  byScore: boolean
}

export function hasLimits(bounds: Limits) {
  return metrics.some((k) => bounds.minimum[k] !== undefined || bounds.maximum[k] !== undefined)
}
export function impossible(bounds: Limits) {
  return metrics.some((k) => (bounds.minimum[k] ?? 0) > (bounds.maximum[k] ?? Infinity))
}
export function screenedVariants(scan: Search, result: Screened): Variant[] {
  return result.rows.flatMap(({ items, cones }, i) =>
    cones.map((index) => {
      const v = scan.choices[index]
      return {
        ...v,
        m: { ...v.m, relics: { items } },
        label: 'Комплект ' + (i + 1) + (v.label ? ' · ' + v.label : ''),
      }
    }),
  )
}

// Turn each bound into a signed minimum. For pruning it is safe to use
// different cones for the best base and the best stat scaling. A piece gets
// an optimistic share of the best possible 2/4 piece bonus. At each complete
// outfit only a single cone and the actual set counts determine eligibility.
function constraints(b: Bases, bounds: Limits) {
  const { seeds, sets } = b
  const extreme = (sign: number) => ({
    ...seeds[0],
    hp: sign * Math.max(...seeds.map((s) => sign * s.hp)),
    spd: sign * Math.max(...seeds.map((s) => sign * s.spd)),
  })
  const low = extreme(-1),
    high = extreme(1)
  return metrics.flatMap((k) =>
    [1, -1].flatMap((sign) => {
      const value = sign > 0 ? bounds.minimum[k] : bounds.maximum[k]
      if (value === undefined) return []
      const weight = (bag: Bag) => Math.max(sign * added(low, bag, k), sign * added(high, bag, k))
      const base = Math.max(...seeds.map((seed) => sign * seed.values[k]))
      const bonuses = Object.fromEntries(
        Object.entries(sets).map(([id, s]) => [id, Math.max(0, weight(s[2]) / 2, weight(s[4]) / 4)]),
      )
      return [{ weight, bonuses, need: sign * value - base - epsilon }]
    }),
  )
}
type Candidate = { item: Piece; score: number; rank: number; gain: number[]; set: number }
type Edge = Candidate & { next: Suffix; potential: number; ceiling: number }
type Suffix = { edges: Edge[]; best: number; high: number[]; ceiling: number }
const dot = (a: number[], b: number[]) => a.reduce((v, x, i) => v + x * b[i], 0)

// Lagrangian relaxation. For any non-negative prices a feasible outfit has
// score <= score + prices · (optimistic stats - targets). Choose prices by
// coordinate descent on the best independent per-slot score. Their precision
// changes search order and pruning efficiency, never the set of valid leaves.
function pricesFor(slots: Candidate[][], need: number[]) {
  const prices = need.map(() => 0)
  if (slots.some((rows) => !rows.length)) return prices
  for (let pass = 0; pass < 3; pass++)
    for (let k = 0; k < need.length; k++) {
      prices[k] = 0
      const rows = slots.map((slot) =>
        slot.map((x) => ({ score: x.score + dot(prices, x.gain), value: x.gain[k] })),
      )
      function sufficient(price: number) {
        let value = 0
        for (const bucket of rows) {
          let top = -Infinity,
            winner = 0
          for (const item of bucket) {
            const score = item.score + price * item.value
            if (score > top) {
              top = score
              winner = item.value
            }
          }
          value += winner
        }
        return value >= need[k]
      }
      if (sufficient(0)) continue
      let lo = 0,
        hi = 1
      while (hi < 1024 && !sufficient(hi)) hi *= 2
      for (let j = 0; j < 17; j++) {
        const mid = (lo + hi) / 2
        if (sufficient(mid)) hi = mid
        else lo = mid
      }
      prices[k] = hi
    }
  return prices
}

// Prefixes with the same unmet set counts have exactly the same suffixes.
// Cache their score ceiling and independent maxima for all active bounds.
function tree(pool: Pool, rules: ReturnType<typeof constraints>) {
  const ids = Object.keys(pool.required)
  const slots = pool.slots.map((bucket) =>
    bucket.map(({ item, score }, rank) => {
      const bag = itemStats(item)
      return {
        item,
        score,
        rank,
        set: ids.indexOf(item.setId),
        gain: rules.map((rule) => rule.weight(bag) + rule.bonuses[item.setId]),
      }
    }),
  )
  const prices = pricesFor(
    slots,
    rules.map((r) => r.need),
  )
  const cache = new Map<string, Suffix>()
  const leaf: Suffix = { edges: [], best: 0, ceiling: 0, high: rules.map(() => 0) }
  function suffix(depth: number, need: number[]): Suffix {
    if (depth === slots.length) return leaf
    const key = depth + '_' + need.join('_')
    const hit = cache.get(key)
    if (hit) return hit
    const edges: Edge[] = [],
      high = rules.map(() => -Infinity)
    let best = -Infinity
    const remaining = need.reduce((a, b) => a + b, 0)
    for (const { item, score, rank, set, gain } of slots[depth]) {
      const used = need[set] > 0
      if (remaining - Number(used) > slots.length - depth - 1) continue
      const next = suffix(depth + 1, used ? need.with(set, need[set] - 1) : need)
      if (next.best === -Infinity) continue
      for (let k = 0; k < rules.length; k++) high[k] = Math.max(high[k], gain[k] + next.high[k])
      best = Math.max(best, score + next.best)
      edges.push({
        item,
        score,
        rank,
        gain,
        set,
        next,
        potential: score + next.best,
        ceiling: score + dot(prices, gain) + next.ceiling,
      })
    }
    edges.sort((a, b) => b.ceiling - a.ceiling || b.potential - a.potential || a.rank - b.rank)
    const node = { edges, high, best, ceiling: edges[0]?.ceiling ?? -Infinity }
    cache.set(key, node)
    return node
  }
  return { root: suffix(0, Object.values(pool.required)), prices }
}
const order = (a: Choice, b: Choice) => b.score - a.score || a.rank - b.rank
function keep(rows: Choice[], choice: Choice, limit: number) {
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (order(choice, rows[mid]) < 0) hi = mid
    else lo = mid + 1
  }
  if (lo < limit) rows.splice(lo, 0, choice)
  if (rows.length > limit) rows.pop()
}

export function screen(
  pool: Pool,
  b: Bases,
  bounds: Limits,
  budget = 2_500_000,
  progress?: (n: number) => void,
): Screened {
  const result: Screened = { rows: [], checked: 0, passed: 0, visits: 0, incomplete: false, byScore: false }
  if (!pool.limit || !b.seeds.length || !pool.total || impossible(bounds)) return result
  const full = pool.total * b.seeds.length <= 50000
  const rules = constraints(b, bounds)
  const { root, prices } = tree(pool, rules)
  if (root.best === -Infinity || rules.some((r, i) => root.high[i] < r.need)) return result
  const items: Piece[] = []
  const demand = rules.map((r) => r.need)
  function tryOutfit(score: number, rank: number) {
    const cones = []
    const start = pool.current && items.every((x) => pool.current!.has(x.id)) ? 1 : 0
    for (let i = start; i < b.seeds.length; i++) {
      result.checked++
      if (meets(projectSheet(b.seeds[i], b.sets, items), bounds.minimum, bounds.maximum)) cones.push(i)
    }
    if (!cones.length) return
    result.passed += cones.length
    keep(result.rows, { items: items.slice(), score, rank, cones }, pool.limit)
  }
  function visit(node: Suffix, score: number, rank: number) {
    const offset = score - dot(prices, demand)
    for (const edge of node.edges) {
      if (result.visits >= budget || result.checked >= 400000) {
        result.incomplete = true
        return
      }
      if ((++result.visits & 16383) === 0) progress?.(result.checked)
      const sum = score + edge.score
      const tie = rank + edge.rank
      const worst = result.rows[pool.limit - 1]
      if (!full && worst) {
        const bound = score + edge.potential
        if (offset + edge.ceiling < worst.score - epsilon) {
          result.byScore = true
          break
        }
        if (bound < worst.score - epsilon || (bound <= worst.score && tie > worst.rank)) {
          result.byScore = true
          continue
        }
      }
      if (!full && demand.some((v, k) => edge.gain[k] + edge.next.high[k] < v)) continue
      items.push(edge.item)
      if (!edge.next.edges.length) tryOutfit(sum, tie)
      else {
        for (let k = 0; k < rules.length; k++) demand[k] -= edge.gain[k]
        visit(edge.next, sum, tie)
        for (let k = 0; k < rules.length; k++) demand[k] += edge.gain[k]
      }
      items.pop()
      if (result.incomplete) return
    }
  }
  visit(root, 0, 0)
  // Charge a battle only for a qualifying pair. Do not arbitrarily drop
  // cones from the last outfit or favor the file's first rows.
  let remaining = 1024
  for (const [i, row] of result.rows.entries()) {
    remaining -= row.cones.length
    if (remaining < 0) {
      result.rows.length = i
      break
    }
  }
  return result
}
