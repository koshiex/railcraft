import { compareOutcomes, defeatGoal, rankingScore, firstLethal } from '../shared/objective.js'
import type { Profile, Report, AttackEnergy } from './domain'

export type EnergyRuns = {
  charId: string
  credits: number[]
  drained: number[]
  count: number[]
  first: (number | null)[]
}
export type Series = {
  energyRuns?: EnergyRuns[]
  reinforcements?: {
    goal: number
    defeats: number[]
    effective: number[]
    removedHP?: number[]
    meanRemovedHP?: number
    removedP10?: number
    removedP90?: number
    meanDefeats: number
    meanEffective: number
    p10: number
    p90: number
  }
  dreamWipe?: number[]
  lethal?: number[]
  enemyEnergy?: (AttackEnergy & { charId: string })[]
  incoming?: { charId: string; owner?: string; direct: number; adjacent: number }[]
  reachedAt?: (number | null)[]
  spentCycles?: (number | null)[]
  targetDamage?: number
  model: string
  release: string
  baseline: number
  seed: number
  iterations: number
  totals: number[]
  rotations: number
  fallback: number
  minimum: number
  maximum: number
  mean: number
  deviation: number
  standardError: number
  p10: number
  p50: number
  p90: number
  histogram: { from: number; to: number; count: number }[]
}
export function checkReplay(data: Report, series: Series, index: number) {
  const differs = series.energyRuns?.some((row, i) => {
    const member = data.byMember[i]
    const ults = data.timeline.filter((e) => e.action === 'Q' && e.charId === row.charId)
    return (
      row.charId !== member?.charId ||
      row.count[index] !== ults.length ||
      row.first[index] !== (ults[0]?.av ?? null) ||
      row.credits[index] !== (member.enemyEnergy?.credited ?? 0) ||
      row.drained[index] !== (member.enemyEnergy?.drained ?? 0)
    )
  })
  if (
    differs ||
    data.total !== series.totals[index] ||
    data.search.seed !== series.seed ||
    data.search.index !== index ||
    data.release !== series.release ||
    (data.dreamWipe != null) !== !!series.dreamWipe?.includes(index) ||
    !!firstLethal(data.byMember) !== !!series.lethal?.includes(index) ||
    data.model !== series.model ||
    data.reachedAt !== series.reachedAt?.[index] ||
    data.spentCycles !== series.spentCycles?.[index] ||
    data.reinforcements?.defeats !== series.reinforcements?.defeats[index] ||
    data.reinforcements?.effective !== series.reinforcements?.effective[index] ||
    (series.spentCycles && rankingScore(data) !== series.reinforcements?.removedHP?.[index])
  )
    throw new Error('Результат отличается от серии. Рассчитайте её ещё раз.')
}
export function withoutLethal(s: Pick<Series, 'lethal' | 'reachedAt'>) {
  if (!s.lethal?.length || !s.reachedAt) return
  const unsafe = new Set(s.lethal)
  return s.reachedAt.filter((t, i) => t != null && !unsafe.has(i)).length
}
type Sample = Pick<Series, 'totals' | 'reachedAt' | 'reinforcements' | 'spentCycles'>
export const comparisonMean = (s: Series) =>
  s.reinforcements?.meanRemovedHP ?? s.reinforcements?.meanEffective ?? s.mean
const scores = (s: Sample) => s.reinforcements?.removedHP ?? s.reinforcements?.effective ?? s.totals

export function paired(base: Sample, other: Sample) {
  let wins = 0,
    ties = 0
  const before = scores(base)
  const diffs = scores(other).map((total, i) => {
    const order = compareOutcomes(
      other.reachedAt?.[i],
      base.reachedAt?.[i],
      total,
      before[i],
      other.spentCycles?.[i],
      base.spentCycles?.[i],
    )
    if (order < 0) wins++
    if (order === 0) ties++
    return total - before[i]
  })
  const n = diffs.length
  const delta = diffs.reduce((s, x) => s + x, 0) / n
  // Common random numbers. Estimate the variance of the paired differences
  // directly to retain covariance, including when both rotations coincide.
  const error = Math.sqrt(diffs.reduce((s, x) => s + (x - delta) ** 2, 0) / (n - 1) / n)
  const times = other.reachedAt?.filter((t) => t != null)
  const cycles = other.spentCycles?.filter((t) => t != null)
  return {
    delta,
    error,
    wins,
    ties,
    ...(times
      ? {
          reached: times.length,
          ...(cycles?.length ? { averageCycles: cycles.reduce((s, x) => s + x, 0) / cycles.length } : {}),
          averageAV: times.length ? times.reduce((s, x) => s + x, 0) / times.length : null,
        }
      : {}),
  }
}

export type Challenger = { name: string; team: Profile['team']; baseline: number }
type Job = { profile: Profile; seed: number; iterations: number }
export type ComparisonRow = {
  index: number
  name: string
  profile: Profile
  series: Series
  comparison: ReturnType<typeof paired>
}
function order(a: ComparisonRow, b: ComparisonRow) {
  const x = a.comparison,
    y = b.comparison
  const reached = (y.reached ?? 0) - (x.reached ?? 0)
  return (
    reached ||
    compareOutcomes(
      x.averageAV,
      y.averageAV,
      comparisonMean(a.series),
      comparisonMean(b.series),
      x.averageCycles,
      y.averageCycles,
    ) ||
    a.index - b.index
  )
}

// Pin battle settings to the current profile; only the team can vary.
// Element zero is always the current team, regardless of completion order.
export async function runComparison(
  p: Profile,
  entries: Challenger[],
  iterations: number,
  seed: number,
  signal: AbortSignal,
  execute: (job: Job) => Promise<Series>,
  progress: (n: number) => void,
): Promise<ComparisonRow[]> {
  const reports: Series[] = []
  const profiles = entries.map((e) => ({ ...p, team: e.team }))
  let next = 0,
    complete = 0
  async function lane() {
    while (next < entries.length) {
      signal.throwIfAborted()
      const i = next++
      const run = await execute({ profile: profiles[i], seed, iterations })
      signal.throwIfAborted()
      if (
        run.seed !== seed ||
        run.iterations !== iterations ||
        run.totals.length !== iterations ||
        run.baseline !== entries[i].baseline ||
        run.targetDamage !== p.battle.targetDamage ||
        run.reinforcements?.removedHP?.length !== (p.enemy.defeatAll ? iterations : undefined) ||
        run.spentCycles?.length !== (p.enemy.defeatAll ? iterations : undefined) ||
        run.reinforcements?.goal !== defeatGoal(p.enemy) ||
        run.reachedAt?.length !== (p.battle.targetDamage || defeatGoal(p.enemy) ? iterations : undefined)
      ) {
        throw new Error('Изменились условия расчёта. Обновите подбор и повторите серию.')
      }
      reports[i] = run
      progress(++complete)
    }
  }
  await Promise.all([lane(), lane()])
  signal.throwIfAborted()
  const base = reports[0]
  return entries
    .map(({ name }, index) => {
      const series = reports[index]
      if (series.model !== base.model || series.release !== base.release)
        throw new Error('Изменилась версия расчёта. Обновите страницу.')
      return { name, profile: profiles[index], index, series, comparison: paired(base, series) }
    })
    .sort(order)
}
