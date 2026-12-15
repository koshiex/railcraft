import type { Inventory, Member, Profile, Piece, Ranked, Row } from './domain.ts'
import { reconcile, pieceKey } from './ownership.ts'
import { rankOrder, rankingScore } from '../shared/objective.js'

type Variable = {
  id: string
  hero: string
  slot: Piece['slot']
  current: number
  values: Piece['subStats'][]
  inBase: boolean
  inSwap: boolean
}
type Plan = { variables: Variable[]; scenarios: number[][]; total: string; exhaustive: boolean }
const items = (m: Member) => (m.relics && 'items' in m.relics ? m.relics.items : [])

// The baseline and the replacement are two views of a single inventory.
// Identify the actual rows after the same remap as the gear search, never
// by the (possibly stale) serial number alone.
function uncertainItems(p: Profile, slot: number, m: Member, inventory: Inventory) {
  const variables: Variable[] = []
  if (!inventory.speedBounds) return variables
  const resolved = reconcile(p, slot, inventory).items
  const byId = new Map(inventory.speedBounds.rows.map((row) => [resolved[row.index].id, row]))
  function include(hero: Member, inBase: boolean, inSwap: boolean) {
    if (hero.statOverrides.spd !== undefined) return
    for (const item of items(hero)) {
      const row = byId.get(item.id)
      if (!row) continue
      const match = resolved[row.index]
      if (!row.values.some((subStats) => pieceKey({ ...match, subStats }) === pieceKey(item))) continue
      const old = variables.find((x) => x.id === item.id)
      if (old) {
        old.inBase ||= inBase
        old.inSwap ||= inSwap
        continue
      }
      const current = row.values.findIndex((subStats) => pieceKey({ ...item, subStats }) === pieceKey(item))
      if (current < 0) continue
      variables.push({
        id: item.id,
        hero: hero.charId,
        slot: item.slot,
        current,
        values: row.values,
        inBase,
        inSwap,
      })
    }
  }
  include(p.team[slot], true, false)
  include(m, false, true)
  p.team.forEach((ally, i) => {
    if (i !== slot) include(ally, true, true)
  })
  return variables
}

export function scenarioPlan(p: Profile, slot: number, m: Member, inventory: Inventory, limit: number): Plan {
  const variables = uncertainItems(p, slot, m, inventory)
  const count = variables.reduce((n, x) => n * BigInt(x.values.length), 1n)
  const target = variables.length ? Math.min(limit, Number(count)) : 0
  const unique = new Map<string, number[]>()
  function add(row: number[]) {
    if (unique.size < target) unique.set(row.join(','), row)
  }
  const original = variables.map((x) => x.current)
  add(original)
  add(variables.map(() => 0))
  add(variables.map((x) => x.values.length - 1))
  // Include single-item perturbations. A speed breakpoint can reverse a
  // recommendation even when all-slow and all-fast have the same winner.
  const widest = Math.max(0, ...variables.map((v) => v.values.length))
  for (let step = 1; step < widest; step++)
    variables.forEach((v, i) => {
      if (step < v.values.length) add(original.with(i, (v.current + step) % v.values.length))
    })
  // A coprime stride visits every mixed-radix index exactly once, without
  // constructing a Cartesian product. These are scenarios, not probabilities.
  function gcd(x: bigint, y: bigint): bigint {
    return y ? gcd(y, x % y) : x
  }
  let stride = (count * 618033n) / 1000000n + 1n
  while (gcd(count, stride) !== 1n) stride++
  for (let index = 0n; unique.size < target; index = (index + stride) % count) {
    let n = index
    add(
      variables.map((v) => {
        const base = BigInt(v.values.length),
          digit = Number(n % base)
        n /= base
        return digit
      }),
    )
  }
  return {
    variables,
    total: String(count),
    scenarios: [...unique.values()],
    exhaustive: count === BigInt(unique.size),
  }
}

export function resolvePair(p: Profile, slot: number, variant: Member, plan: Plan, scenario: number[]) {
  const values = new Map(plan.variables.map((v, i) => [v.id, v.values[scenario[i]]]))
  function update(m: Member) {
    if (!m.relics || !('items' in m.relics)) return m
    return {
      ...m,
      relics: {
        items: m.relics.items.map((x) => (values.has(x.id) ? { ...x, subStats: values.get(x.id)! } : x)),
      },
    }
  }
  if (variant.charId !== p.team[slot].charId)
    throw new Error('Проверка скорости доступна для одного и того же героя.')
  const team = p.team.map(update)
  return { profile: { ...p, team }, variant: update(variant) }
}

export type Observation = { scenario: number[]; base: Row; swap: Row }
type Job = { profile: Profile; slot: number; variants: Member[] }
type Pair = { index: number; base: number; swap: number }
type Batch = { profile: Profile; members: Member[]; ids: Map<string, number>; pairs: Pair[] }

// A single rank batch may combine different readings of a selected member.
// Different allies require separate profiles. Reuse a simulated row across
// scenarios differing only on a piece that the other build equips.
function batches(p: Profile, slot: number, member: Member, plan: Plan) {
  const jobs = new Map<string, Batch>()
  const others = plan.variables.flatMap((x, i) => (x.hero === member.charId ? [] : [i]))
  plan.scenarios.forEach((scenario, index) => {
    const { profile, variant } = resolvePair(p, slot, member, plan, scenario)
    const key = others.map((i) => scenario[i]).join(',')
    let job = jobs.get(key)
    if (!job) {
      job = { profile, members: [], ids: new Map([[JSON.stringify(profile.team[slot]), -1]]), pairs: [] }
      jobs.set(key, job)
    }
    const group = job
    function get(m: Member) {
      const signature = JSON.stringify(m)
      const prev = group.ids.get(signature)
      if (prev !== undefined) return prev
      const id = group.members.push(m) - 1
      group.ids.set(signature, id)
      return id
    }
    job.pairs.push({ index, base: get(profile.team[slot]), swap: get(variant) })
  })
  return [...jobs.values()]
}
export async function evaluateSensitivity(
  p: Profile,
  slot: number,
  m: Member,
  plan: Plan,
  signal: AbortSignal,
  execute: (job: Job) => Promise<Ranked>,
  progress: (n: number) => void,
) {
  const output: Observation[] = []
  const work = batches(p, slot, m, plan)
  const step = Math.min(32, Math.max(1, Math.floor(1536 / (p.battle.cycles * p.options.beamWidth))))
  let next = 0,
    complete = 0
  async function lane() {
    while (next < work.length) {
      signal.throwIfAborted()
      const { profile, members, pairs } = work[next++]
      const rows = new Map<number, Row>()
      if (!members.length) members.push(profile.team[slot])
      for (let i = 0; i < members.length; i += step) {
        signal.throwIfAborted()
        const result = await execute({ profile, slot, variants: members.slice(i, i + step) })
        signal.throwIfAborted()
        for (const { index, ...row } of result.rows) rows.set(index === -1 ? -1 : index + i, row)
      }
      for (const pair of pairs) {
        const base = rows.get(pair.base),
          swap = rows.get(pair.swap)
        if (!base || !swap) throw new Error('Сервер вернул неполные результаты сравнения.')
        output[pair.index] = { scenario: plan.scenarios[pair.index], base, swap }
      }
      complete += pairs.length
      progress(complete)
    }
  }
  await Promise.all([lane(), lane()])
  return output
}

export const difference = ({ base, swap }: Observation) => rankingScore(swap) - rankingScore(base)
export const outcome = ({ base, swap }: Observation) => Math.sign(rankOrder(base, swap))
export function summarize(rows: Observation[]) {
  const wins = rows.filter((r) => outcome(r) > 0).length
  const losses = rows.filter((r) => outcome(r) < 0).length
  const ties = rows.length - wins - losses
  return { wins, losses, ties, flips: !!wins && !!losses }
}
