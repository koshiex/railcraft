import { accountInventory, accountOutfits, piecesOf, type Allocation } from './account-inventory.ts'
import { compatible, feasibleEight, generateLineups, lineupCount, type Lineup } from './account-teams.ts'
import {
  planMatchups,
  comparePerformance,
  evaluateFloor,
  type Job,
  type Clear,
  type RankedPair,
  type Candidate,
  type Settings,
  type Plan,
} from './floor.ts'
import type { Repeats } from './floor-series.ts'
import { hero, type Catalog, type Member, type Preset, type Inventory } from './domain.ts'

export const depths = {
  quick: { label: 'Быстро', perSide: 12, orders: 1, finalists: 4, leaders: 1, trials: 8, rounds: 1 },
  normal: { label: 'Обычно', perSide: 70, orders: 6, finalists: 10, leaders: 3, trials: 12, rounds: 2 },
  deep: { label: 'Подробно', perSide: 210, orders: 24, finalists: 20, leaders: 5, trials: 24, rounds: 3 },
}
export type SearchOptions = Allocation & { depth: keyof typeof depths; stability: boolean }
export const searchDefaults: SearchOptions = { gear: 'spares', depth: 'normal', stability: true, assign: {} }
type Match = [Candidate, Candidate]
export type SearchProgress = {
  series?: boolean
  positioning?: boolean
  round: number
  done: number
  total: number
}
const lineupId = (team: Member[]) => team.map((t) => t.charId).join('-')

// Try new gear and repeat fights for leaders and fast alternatives that lost someone in
// the expected-value simulation. Crit rolls and enemy targeting can change
// survival. Give different lineups a turn before retrying a second outfit.
export function finalists(rows: RankedPair[], count: number) {
  if (rows.length <= count) return rows
  if (count === 1) return rows.slice(0, 1)
  const selected = new Set<RankedPair>()
  const used = new Set<string>()
  const fastest = rows.toSorted((a, b) => comparePerformance(a.score, b.score))
  function add(list: RankedPair[], limit: number) {
    for (const row of list) {
      if (selected.size >= limit) break
      const key = lineupId(row.left.profile.team) + '|' + lineupId(row.right.profile.team)
      if (used.has(key)) continue
      used.add(key)
      selected.add(row)
    }
  }
  add(rows, Math.ceil(count * 0.65))
  add(fastest, count)
  for (const row of rows) {
    if (selected.size >= count) break
    selected.add(row)
  }
  return rows.filter((t) => selected.has(t))
}

// In the six-order pass each pair of heroes occupies the two middle
// positions once. A blast can reach either neighbour. The full pass also
// varies the left/right order and which hero acts first on tied speeds.
const centres = [
  [0, 1, 2, 3],
  [1, 2, 3, 0],
  [2, 3, 0, 1],
  [3, 0, 1, 2],
  [0, 1, 3, 2],
  [3, 2, 0, 1],
]
function permutations(values: number[]): number[][] {
  if (!values.length) return [[]]
  return values.flatMap((i) => permutations(values.filter((v) => v !== i)).map((rest) => [i, ...rest]))
}
const allOrders = permutations([0, 1, 2, 3])
const fightPair = (row: Plan['pairs'][number]) => row.left.index + '|' + row.right.index

function teamKey(team: Member[]) {
  return JSON.stringify(
    team.map((t) => [t.charId, t.coneSource?.copyId, t.coneSource?.owner, ...piecesOf(t).map((r) => r.id)]),
  )
}

export function accountPlan(
  c: Catalog,
  file: Inventory,
  presets: Preset[],
  s: Settings,
  options: SearchOptions,
) {
  const stock = accountInventory(c, file, options)
  const space = lineupCount(stock.heroes, options.assign)
  const outfits = accountOutfits(c, stock)
  const candidates = new Map<string, Candidate>()
  const matches: Match[] = []
  const { perSide, leaders, trials, rounds, orders, finalists: limit } = depths[options.depth]
  function get(team: Member[]): Candidate {
    const key = teamKey(team)
    if (!candidates.has(key))
      candidates.set(key, {
        key: 'account' + candidates.size,
        name: team.map((m) => hero(c, m.charId).name).join(', '),
        team,
      })
    return candidates.get(key)!
  }
  const matched = new Set<string>()
  function join(left: Candidate, right: Candidate, into: Match[], seen = matched) {
    const id = left.key + '|' + right.key
    if (seen.has(id)) return false
    seen.add(id)
    into.push([left, right])
    return true
  }
  const baseline = space ? feasibleEight(stock, options.assign) : undefined
  if (baseline) {
    const groups = ([1, 2] as const).map((half) =>
      generateLineups(c, stock, presets, s, options.assign, half, baseline),
    )
    const used = [new Set<string>(), new Set<string>()]
    const seen = [new Set<string>(), new Set<string>()]
    const chosen = [new Map<string, Lineup>(), new Map<string, Lineup>()]
    const forced = Object.values(options.assign).some((x) => x !== 'skip')
    const complete = () => used.every((t) => t.size === perSide)
    function offer(left: Lineup, right: Lineup) {
      if (!compatible(left, right, stock.limits)) return false
      const team = outfits.dress([...left.team, ...right.team])
      if (!team) return false
      const a = get(team.slice(0, 4)),
        b = get(team.slice(4))
      if ([a, b].some((t, i) => used[i].size >= perSide && !used[i].has(t.key))) return false
      if (!join(a, b, matches)) return false
      for (const [i, t] of [a, b].entries()) {
        used[i].add(t.key)
        for (const m of t.team) seen[i].add(m.charId)
        const group = i ? right : left
        chosen[i].set(group.key, group)
      }
      return true
    }
    // First choose complementary pairs. Preserve space for new heroes and
    // try the opposite orientation under the same encounter rules.
    const length = Math.max(groups[0].length, groups[1].length)
    for (const diverse of [true, false]) {
      for (let i = 0; i < length && !complete(); i++)
        for (const side of [0, 1]) {
          if (used[side].size === perSide) continue
          const x = groups[side][i]
          if (!x || chosen[side].has(x.key)) continue
          if (
            diverse &&
            i >= 3 &&
            used[side].size < perSide * 0.6 &&
            x.team.every((h) => seen[side].has(h.char.id))
          )
            continue
          for (const y of groups[1 - side]) {
            if (used[1 - side].size >= perSide && !chosen[1 - side].has(y.key)) continue
            if (side ? offer(y, x) : offer(x, y)) {
              if (!forced && !complete()) offer(side ? x : y, side ? y : x)
              break
            }
          }
        }
    }
    // Cross the shortlists with fresh joint allocation for every match.
    // More legal pairs often require zero additional simulations.
    for (const a of chosen[0].values()) for (const b of chosen[1].values()) offer(a, b)
  }
  const plan = planMatchups(c, matches, s)
  function refine(rows: RankedPair[], previous: Plan) {
    const existing: Match[] = previous.pairs.map((p) => [p.left.candidate, p.right.candidate])
    const keys = new Set(existing.map(([l, r]) => l.key + '|' + r.key))
    const additions: Match[] = []
    const tested = new Set<string>()
    for (const row of finalists(rows, leaders)) {
      const a = row.left.profile.team,
        b = row.right.profile.team
      const id = lineupId(a) + '|' + lineupId(b)
      if (tested.has(id)) continue
      tested.add(id)
      let count = 0
      for (const team of outfits.variations([...a, ...b])) {
        if (join(get(team.slice(0, 4)), get(team.slice(4)), additions, keys) && ++count >= trials) break
      }
    }
    if (!additions.length) return
    return planMatchups(c, existing.concat(additions), s)
  }
  function arrange(rows: RankedPair[], previous: Plan) {
    if (orders === 1 || !rows.length) return previous
    const variants = orders === 6 ? centres : allOrders
    const matches: Match[] = previous.pairs.map((p) => [p.left.candidate, p.right.candidate])
    const seen = new Set(matches.map(([a, b]) => a.key + '|' + b.key))
    const arrangeTeam = (team: Member[]) => variants.map((order) => get(order.map((i) => team[i])))
    // The two halves are independent only within the same allocation.
    // N × N orders cost at most 2 × (N − 1) new simulations per pair.
    for (const { left, right } of finalists(rows, leaders)) {
      const a = arrangeTeam(left.profile.team),
        b = arrangeTeam(right.profile.team)
      for (const x of a) for (const y of b) join(x, y, matches, seen)
    }
    return planMatchups(c, matches, s)
  }
  return { plan, space, refine, arrange, orders, limit, rounds: options.gear === 'worn' ? 0 : rounds }
}

export type AccountSearch = ReturnType<typeof accountPlan>

export async function evaluateAccount(
  search: AccountSearch,
  signal: AbortSignal,
  execute: (job: Job) => Promise<Clear>,
  progress: (p: SearchProgress) => void,
) {
  const results: Clear[] = []
  let plan = search.plan
  let rows: RankedPair[] = []
  let done = 0
  async function evaluate(round: number, positioning = false) {
    signal.throwIfAborted()
    const total = plan.jobs.length
    progress({ round, done, total, positioning })
    // A round appends matches. planMatchups therefore keeps all previously
    // evaluated job indices, including opposite-node Aha effect variants.
    return evaluateFloor(
      plan,
      signal,
      async (job) => {
        if (results[job.index]) return results[job.index]
        const result = await execute(job)
        signal.throwIfAborted()
        results[job.index] = result
        progress({ round, done: ++done, total, positioning })
        return result
      },
      () => {},
    )
  }
  for (let round = 0; round <= search.rounds; round++) {
    rows = await evaluate(round)
    if (!rows.length || round === search.rounds) break
    signal.throwIfAborted()
    const next = search.refine(rows, plan)
    if (!next) break
    plan = next
  }
  signal.throwIfAborted()
  // Preserve the pre-positioning shortlist. Otherwise many orders of one
  // team can crowd all other compositions out of the stability check.
  const selected = new Set(finalists(rows, search.limit).map(fightPair))
  const initial = plan.pairs.length
  plan = search.arrange(rows, plan)
  const placements = plan.pairs.length - initial
  if (placements) {
    for (const row of plan.pairs.slice(initial)) selected.add(fightPair(row))
    rows = await evaluate(0, true)
  }
  const shortlist = rows.filter((row) => selected.has(fightPair(row)))
  return {
    rows,
    jobs: done,
    compositions: search.plan.pairs.length,
    space: search.space,
    shortlist,
    orders: search.orders,
    placements,
  }
}

export type AccountResult = Awaited<ReturnType<typeof evaluateAccount>> & {
  samples?: Map<RankedPair, Repeats>
  sampleError?: string
}
