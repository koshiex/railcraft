import { hasScriptedAttacks } from '../shared/formation.js'
import { runNodeJobs, type RankedPair } from './floor.ts'
import type { Series } from './series'
import type { Profile } from './domain'

type Side = RankedPair['left']

export function summarizeNode(s: Series) {
  const captured = new Set(s.dreamWipe)
  const unsafe = new Set([...(s.lethal ?? []), ...captured])
  const cycles = s.spentCycles!
  const late = (x: number | null, i: number) => x == null && !unsafe.has(i)
  const timeouts = cycles.filter(late).length
  const first = cycles.findIndex(late)
  return {
    series: s,
    seed: s.seed,
    unsafe,
    captured,
    firstCapture: s.dreamWipe?.length ? Math.min(...s.dreamWipe) + 1 : null,
    cycles,
    timeouts,
    firstTimeout: first >= 0 ? first + 1 : null,
    firstLethal: s.lethal?.length ? Math.min(...s.lethal) + 1 : null,
    success: cycles.filter((x, i) => x != null && !unsafe.has(i)).length,
  }
}
type NodeSample = ReturnType<typeof summarizeNode>

// Pair attempt i of one node with attempt i of the other, using distinct
// seeds. This keeps every observed success and failure individually replayable.
export function summarizePair(left: NodeSample, right: NodeSample) {
  let success = 0,
    unsafe = 0,
    captured = 0,
    firstSuccess: number | null = null,
    fast = 0,
    sum = 0
  const iterations = left.cycles.length
  for (let i = 0; i < iterations; i++) {
    const a = left.cycles[i],
      b = right.cycles[i]
    if (left.captured.has(i) || right.captured.has(i)) captured++
    if (left.unsafe.has(i) || right.unsafe.has(i)) unsafe++
    else if (a != null && b != null) {
      firstSuccess ??= i + 1
      success++
      sum += a + b
      if (a + b <= 10) fast++
    }
  }
  return {
    left,
    right,
    iterations,
    success,
    unsafe,
    captured,
    firstSuccess,
    fast,
    incomplete: iterations - success - unsafe,
    meanCycles: success ? sum / success : null,
  }
}
export type Repeats = ReturnType<typeof summarizePair>
export function compareRepeats(a: Repeats, b: Repeats) {
  return b.success - a.success || b.fast - a.fast || (a.meanCycles ?? 0) - (b.meanCycles ?? 0)
}

export function orderWithSamples(rows: RankedPair[], samples: Map<RankedPair, Repeats>) {
  return rows.toSorted((a, b) => {
    const left = samples.get(a),
      right = samples.get(b)
    if (!left || !right) return Number(!!right) - Number(!!left)
    return compareRepeats(left, right)
  })
}

export const repeatDefaults = { seed: 73101, iterations: 32 }

export function seriesJobs(rows: RankedPair[]) {
  const unique = new Map<number, Side>()
  for (const { left, right } of rows) {
    unique.set(left.index, left)
    unique.set(right.index, right)
  }
  return [...unique.values()]
}

type Settings = { seed: number; iterations: number }
type Query = Settings & { profile: Profile }
function checkSeries(s: Series, job: Side, { seed, iterations }: Settings) {
  const hits = hasScriptedAttacks(job.profile.enemy)
  if (
    s.model !== job.result.model ||
    s.baseline !== job.result.total ||
    s.seed !== seed ||
    s.iterations !== iterations ||
    s.totals.length !== iterations ||
    s.reinforcements?.goal !== job.result.goal ||
    s.reachedAt?.length !== iterations ||
    s.spentCycles?.length !== iterations ||
    s.spentCycles.some((x, i) => {
      const av = s.reachedAt![i]
      return x === null
        ? av !== null
        : !Number.isInteger(x) || x < 0 || av == null || !Number.isFinite(av) || av < 0
    }) ||
    hits !== Array.isArray(s.lethal) ||
    s.lethal?.some((i) => !Number.isInteger(i) || i < 0 || i >= iterations) ||
    new Set(s.lethal).size !== (s.lethal?.length ?? 0) ||
    (s.dreamWipe !== undefined &&
      (!Array.isArray(s.dreamWipe) ||
        s.dreamWipe.some(
          (i) => !Number.isInteger(i) || i < 0 || i >= iterations || s.spentCycles![i] !== null,
        ) ||
        new Set(s.dreamWipe).size !== s.dreamWipe.length))
  ) {
    throw new Error('Изменились условия расчёта. Обновите рейтинг пар и повторите серию.')
  }
  return summarizeNode(s)
}
export async function evaluateRepeats(
  rows: RankedPair[],
  opts: Settings,
  signal: AbortSignal,
  execute: (query: Query, job: Side) => Promise<Series>,
  progress: (done: number) => void,
) {
  const { seed, iterations } = opts
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967294 ||
    !Number.isInteger(iterations) ||
    iterations < 2 ||
    iterations > 512
  )
    throw new Error('Проверьте начальное число и число боёв.')
  const reports = await runNodeJobs(
    seriesJobs(rows),
    signal,
    async (job) => {
      const query = { profile: job.profile, seed: seed + job.half - 1, iterations }
      return checkSeries(await execute(query, job), job, query)
    },
    progress,
  )
  return new Map(rows.map((row) => [row, summarizePair(reports[row.left.index], reports[row.right.index])]))
}
