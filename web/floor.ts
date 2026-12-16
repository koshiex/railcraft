import { identity } from '../shared/schema.js'
import { focusOf, withNode } from '../shared/hall.js'
import { ahaEquipped } from '../shared/aha.js'
import type { Aha } from './aha'
import type { Catalog, Profile, Member, Stage, Report, FirstLethal } from './domain'

export type Candidate = { key: string; name: string; team: Member[] }
export type Settings = {
  floor: number
  focus: number[]
  cycles: number
  beamWidth: number
  techniques: boolean
  attacks: boolean
  stopOnLethal?: boolean
  castorice?: boolean
  nikador: boolean
  echo: boolean
  aha: Aha
}
export function floorStages(floor: number, stages: Stage[]) {
  return [1, 2].flatMap((half) =>
    [1, 2].map((wave) => {
      const found = stages.find((w) => w.key === [floor, half, wave].join('.'))
      if (!found) throw new Error('Этаж недоступен.')
      return found
    }),
  )
}
export function floorSettings(floor: number, stages: Stage[]): Settings {
  return {
    floor,
    focus: floorStages(floor, stages).map(focusOf),
    cycles: 6,
    beamWidth: 8,
    techniques: false,
    attacks: true,
    nikador: true,
    echo: true,
    aha: 'off',
  }
}
export type Half = 1 | 2
export type Job = { index: number; candidate: Candidate; half: Half; profile: Profile }
type Pair = { left: Job; right: Job }

function worn(t: Member[]) {
  return t.flatMap((m) => (m.relics && 'items' in m.relics ? m.relics.items.map((x) => x.id) : []))
}
export function conflict(a: Member[], b: Member[]) {
  if (a.some((m) => b.some((n) => identity(m.charId) === identity(n.charId)))) return 'hero'
  const pieces = new Set(worn(a))
  if (worn(b).some((id) => pieces.has(id))) return 'relic'
  // Model ID and superimposition alone do not identify a physical copy.
  // A source slot from one snapshot can belong to only one equipped cone.
  for (const { coneSource: x } of a) {
    if (!x) continue
    for (const { coneSource: y } of b)
      if (y && ((x.copyId && x.copyId === y.copyId) || (x.owner && x.owner === y.owner))) return 'cone'
  }
}
export function planFloor(c: Catalog, left: Candidate[], right: Candidate[], s: Settings) {
  function* combinations(): Generator<[Candidate, Candidate]> {
    for (const a of left) for (const b of right) yield [a, b]
  }
  return planMatchups(c, combinations(), s)
}

// Account-wide allocation may depend on both teams. Keep the chosen outfits
// together instead of taking a second Cartesian product after allocating them.
export function planMatchups(c: Catalog, matches: Iterable<[Candidate, Candidate]>, s: Settings) {
  const cache = new Map<string, Job>()
  const jobs: Job[] = []
  const pairs: Pair[] = []
  const blocked = { hero: 0, relic: 0, cone: 0 }
  const elation = new Set(c.characters.filter((x) => x.path === 'Elation').map((x) => x.id))
  function job(candidate: Candidate, other: Candidate, half: Half) {
    const { team } = candidate
    const aeon = other.team.find((m) => m.charId === '1511')
    let aha: Aha = 'off'
    if (
      s.aha !== 'off' &&
      !team.some((m) => m.charId === '1511') &&
      team.some((m) => elation.has(m.charId))
    ) {
      // The bench aura loses its signature if either node borrows that
      // physical copy. When Aha fights, their new loadout takes precedence.
      const lent = (m: Member) => m.coneSource?.owner === '1511' && m.lightcone?.id === '23065'
      aha = aeon ? ahaEquipped(aeon.lightcone) : team.some(lent) || other.team.some(lent) ? 'owned' : s.aha
    }
    const key = half + ':' + aha + ':' + candidate.key
    const done = cache.get(key)
    if (done) return done
    const offset = (half - 1) * 2
    const profile: Profile = withNode(
      {
        version: 1,
        team: team.map((m) => (m.startEnergy == null ? m : { ...m, startEnergy: undefined })),
        battle: {
          cycles: s.cycles,
          startSP: 3,
          startEnergyPct: 0.5,
          ...(s.stopOnLethal && s.attacks ? { stopOnLethal: true } : {}),
        },
        options: {
          beamWidth: s.beamWidth,
          techniques: s.techniques,
          ignoreConditions: false,
          critMode: 'expected',
          aha,
          ...(s.castorice && { castorice: true }),
        },
      },
      c.stages,
      s.floor + '.' + half,
      { focus: s.focus[offset], nextFocus: s.focus[offset + 1], echo: s.echo },
    )
    if (s.attacks === false) profile.enemy.attacks = 'off'
    const boss = profile.enemy.nextWave?.foes[0]
    if (!s.nikador && boss?.nextPhase === 'legion') delete boss.scriptAttack
    const entry = { index: jobs.length, candidate, half, profile }
    jobs.push(entry)
    cache.set(key, entry)
    return entry
  }
  for (const [a, b] of matches) {
    const reason = conflict(a.team, b.team)
    if (reason) {
      blocked[reason]++
      continue
    }
    pairs.push({ left: job(a, b, 1), right: job(b, a, 2) })
  }
  return { jobs, pairs, blocked }
}

export type Clear = {
  firstLethal?: FirstLethal
  stoppedAt?: number
  dreamWipe?: number
  model: string
  transition?: Report['transition']
  reachedAt: number | null
  spentCycles: number | null
  progress: number
  total: number
  hp: number
  effective: number
  entryLoss: number
  minionDamage?: number
  minionKills?: number
  copyDamage?: number
  copyKills?: number
  selfLoss?: number
  healed?: number
  goal: number
  defeats: number
  rotation: Report['rotation']
}
type Outcome = Pick<Clear, 'reachedAt' | 'spentCycles' | 'progress' | 'firstLethal' | 'dreamWipe'>
export function classifyTime(spent: number) {
  const remaining = Math.max(0, 30 - spent)
  return { remaining, met: Number(remaining >= 10) + Number(remaining >= 20) }
}
export function combined(a: Outcome, b: Outcome) {
  const cycles = a.spentCycles != null && b.spentCycles != null ? a.spentCycles + b.spentCycles : null
  return {
    unsafe: Number(!!a.firstLethal || a.dreamWipe != null) + Number(!!b.firstLethal || b.dreamWipe != null),
    completed: Number(a.spentCycles != null) + Number(b.spentCycles != null),
    cycles,
    time: cycles == null ? null : classifyTime(cycles),
    av: a.reachedAt != null && b.reachedAt != null ? a.reachedAt + b.reachedAt : null,
    progress: (a.progress + b.progress) / 2,
    slowest: Math.max(a.reachedAt ?? 0, b.reachedAt ?? 0),
  }
}
type Score = ReturnType<typeof combined>
export function comparePairs(a: Score, b: Score) {
  return Number(a.unsafe > 0) - Number(b.unsafe > 0) || comparePerformance(a, b)
}
export function comparePerformance(a: Score, b: Score) {
  return (
    b.completed - a.completed ||
    (a.cycles ?? 0) - (b.cycles ?? 0) ||
    (a.av ?? 0) - (b.av ?? 0) ||
    b.progress - a.progress ||
    a.slowest - b.slowest
  )
}
export type RankedPair = { score: Score; left: Job & { result: Clear }; right: Job & { result: Clear } }
export type Plan = ReturnType<typeof planFloor>

// Reuse each side exactly once per distinct effect. Leave one worker
// available on a three-worker server for interactive calculations.
export async function runNodeJobs<J extends Job, R>(
  jobs: J[],
  signal: AbortSignal,
  execute: (job: J) => Promise<R>,
  progress: (done: number) => void,
): Promise<R[]> {
  const results: R[] = []
  let next = 0,
    done = 0,
    failed = false
  async function lane() {
    while (next < jobs.length && !failed) {
      signal.throwIfAborted()
      const j = jobs[next++]
      try {
        const result = await execute(j)
        signal.throwIfAborted()
        results[j.index] = result
        if (!failed) progress(++done)
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  await Promise.all([lane(), lane()])
  return results
}

export async function evaluateFloor(
  plan: Plan,
  signal: AbortSignal,
  execute: (job: Job) => Promise<Clear>,
  progress: (done: number) => void,
): Promise<RankedPair[]> {
  const results = await runNodeJobs(plan.jobs, signal, execute, progress)
  const outcomes = plan.jobs.map((j) => ({ ...j, result: results[j.index] }))
  return plan.pairs
    .map((pair) => {
      const left = outcomes[pair.left.index],
        right = outcomes[pair.right.index]
      return { left, right, score: combined(left.result, right.result) }
    })
    .sort((a, b) => comparePairs(a.score, b.score))
}
