import { z } from 'zod'
import { DATA, OVERRIDES, normalizeConfig, simulate } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  buildResult,
  initialState,
  startBattle,
} from '../vendor/engine2/sim.js'
import { fixedPolicy } from '../vendor/engine2/search.js'
import { randomState } from '../vendor/engine2/random.js'
import { weightedTarget } from '../vendor/engine2/aggro.js'
import { defeatGoal, rankingScore, firstLethal } from '../shared/objective.js'
import { hasScriptedAttacks } from '../shared/formation.js'
import { parse, validateProfile } from '../shared/schema.js'
import { catalog } from './catalog.js'
import { configuration, report } from './model.js'

const common = { profile: z.unknown(), seed: z.number().int().min(0).max(4294967295) }
export const trialsSchema = z.strictObject({ ...common, iterations: z.number().int().min(2).max(512) })
export const attemptSchema = z.strictObject({ ...common, index: z.number().int().min(0).max(511) })

// Learn one rotation from expected hits. Never optimize with observed rolls.
// Slot-local instructions follow a character even when turn order changes.
function plan(input, details) {
  const p = validateProfile(input.profile, catalog)
  const cfg = configuration(p, null, details)
  const pilot = simulate({ ...cfg, options: { ...cfg.options, recordPlan: true } })
  const strategy = pilot.search.strategy
  if (strategy.startsWith('baseline:') || strategy === 'beam(ult asap)') {
    for (const [i, m] of cfg.team.entries()) m.policy = fixedPolicy(m.policy, pilot.search.priorities?.[i])
  }
  return { p, cfg, seed: input.seed, plan: pilot.plan, baseline: pilot.total, strategy }
}

function replay(script, index) {
  const ctx = buildContext(DATA, normalizeConfig(script.cfg), OVERRIDES)
  const st = initialState(ctx)
  st.rng = randomState(script.seed, index)
  const positions = ctx.members.map(() => 0)
  let fallback = 0
  startBattle(st, ctx)
  advance(st, ctx)
  while (!st.done) {
    if (st.steps >= 5000) throw new Error('Превышен предел действий в попытке.')
    const { unit, options } = st.pending
    const planned = script.plan[unit][positions[unit]++]
    const automatic = ctx.members[unit].policy.mode === 'auto'
    const match = automatic && planned ? options.find((o) => o.action.code === planned.code) : null
    if (automatic && !match) fallback++
    // applyDecision re-checks skills after an inserted ultimate. For manual
    // rules use the current resources and the actually available actions.
    applyDecision(st, ctx, { action: (match ?? options[0]).action, ults: planned?.ults ?? [] })
    advance(st, ctx)
  }
  const result = buildResult(st, ctx, [])
  if (!Number.isFinite(result.total) || result.total < 0) throw new Error('Некорректный урон в попытке.')
  result.search = { strategy: 'replay', planned: script.strategy, seed: script.seed, index, fallback }
  return result
}

export function attempt(input) {
  const args = parse(attemptSchema, input)
  const script = plan(args, true)
  return report(script.p, replay(script, args.index))
}
const round = (n) => Math.round(n * 100) / 100
function histogram(values) {
  const min = Math.min(...values),
    max = Math.max(...values)
  if (max === min) return [{ from: min, to: max, count: values.length }]
  const n = Math.min(16, Math.ceil(Math.sqrt(values.length)))
  const width = (max - min) / n
  const bins = Array.from({ length: n }, (_, i) => ({
    from: round(min + i * width),
    to: round(min + (i + 1) * width),
    count: 0,
  }))
  for (const v of values) bins[Math.min(n - 1, Math.floor((v - min) / width))].count++
  return bins
}

export function trials(input) {
  const args = parse(trialsSchema, input)
  const script = plan(args, false)
  const incoming =
    weightedTarget(script.p.enemy.incoming?.target) ||
    (!script.p.enemy.incoming && hasScriptedAttacks(script.p.enemy))
      ? script.p.team.map((m) => ({ charId: m.charId, direct: 0, adjacent: 0 }))
      : null
  function rowFor(charId, event) {
    let row = incoming.find((x) => x.charId === charId)
    if (!row) {
      const { owner } = event.incoming.find((r) => r.charId === charId)
      row = { charId, owner, direct: 0, adjacent: 0 }
      incoming.push(row)
    }
    return row
  }
  const dreamWipe = []
  const lethal =
    script.p.enemy.incoming?.rawDamage != null ||
    (!script.p.enemy.incoming && hasScriptedAttacks(script.p.enemy))
      ? []
      : null
  const enemyEnergy = script.p.team.map(({ charId }) => ({
    charId,
    attacks: 0,
    base: 0,
    generated: 0,
    credited: 0,
    overflow: 0,
  }))
  const energyRuns = script.p.team.map(({ charId }) => ({
    charId,
    credits: [],
    drained: [],
    count: [],
    first: [],
  }))
  const trackAttacks = !!script.p.enemy.incoming || hasScriptedAttacks(script.p.enemy)
  const totals = [],
    rotations = new Set(),
    reachedAt = []
  const waves = script.p.enemy.defeatAll
    ? { goal: defeatGoal(script.p.enemy) }
    : script.p.enemy.reinforcements
  const spentCycles = [],
    removedHP = []
  const effective = [],
    defeats = []
  let fallback = 0
  for (let index = 0; index < args.iterations; index++) {
    const r = replay(script, index)
    totals.push(r.total)
    for (const [i, member] of r.byMember.entries()) {
      if (trackAttacks) {
        const record = energyRuns[i]
        const ults = r.timeline.filter((e) => e.action === 'Q' && e.charId === member.charId)
        record.credits.push(member.enemyEnergy?.credited ?? 0)
        record.drained.push(member.enemyEnergy?.drained ?? 0)
        record.count.push(ults.length)
        record.first.push(ults[0]?.av ?? null)
      }
      if (!member.enemyEnergy) continue
      const row = enemyEnergy[i]
      for (const key of ['attacks', 'base', 'generated', 'credited', 'overflow'])
        row[key] += member.enemyEnergy[key]
      if (member.enemyEnergy.drained) row.drained = (row.drained ?? 0) + member.enemyEnergy.drained
      if (member.enemyEnergy.sprite != null) row.sprite = (row.sprite ?? 0) + member.enemyEnergy.sprite
    }
    if (r.dreamWipe != null) dreamWipe.push(index)
    if (lethal && firstLethal(r.byMember)) lethal.push(index)
    if (script.p.battle.targetDamage || waves) reachedAt.push(r.reachedAt)
    if (script.p.enemy.defeatAll) {
      spentCycles.push(r.spentCycles)
      removedHP.push(rankingScore(r))
    }
    if (waves) {
      effective.push(r.reinforcements.effective)
      defeats.push(r.reinforcements.defeats)
    }
    rotations.add(JSON.stringify(r.rotation))
    if (r.search.fallback) fallback++
    if (incoming)
      for (const e of r.timeline) {
        if (!e.targeting) continue
        if (e.targeting.path) {
          for (const id of e.targeting.path) rowFor(id, e).direct++
          continue
        }
        for (const t of e.incoming) {
          if (t.indirect) continue
          const row = rowFor(t.charId, e)
          if (t.charId === e.targeting.focus) row.direct++
          else row.adjacent++
        }
      }
  }
  const mean = totals.reduce((n, x) => n + x, 0) / totals.length
  const deviation = Math.sqrt(totals.reduce((n, x) => n + (x - mean) ** 2, 0) / (totals.length - 1))
  const sorted = totals.toSorted((a, b) => a - b)
  const quantile = (q) => sorted[Math.ceil(q * totals.length) - 1]
  const sortedHP = removedHP.toSorted((a, b) => a - b)
  const effectiveSorted = effective.toSorted((a, b) => a - b)
  return {
    model: catalog.model,
    release: catalog.release,
    baseline: script.baseline,
    seed: args.seed,
    iterations: args.iterations,
    totals,
    rotations: rotations.size,
    ...(incoming ? { incoming } : {}),
    ...(enemyEnergy.some((r) => r.attacks) ? { enemyEnergy, energyRuns } : {}),
    ...(lethal ? { lethal } : {}),
    ...(dreamWipe.length ? { dreamWipe } : {}),
    fallback,
    ...(reachedAt.length ? { reachedAt } : {}),
    ...(spentCycles.length ? { spentCycles } : {}),
    ...(script.p.battle.targetDamage ? { targetDamage: script.p.battle.targetDamage } : {}),
    ...(waves
      ? {
          reinforcements: {
            goal: waves.goal,
            ...(removedHP.length
              ? {
                  removedHP,
                  meanRemovedHP: round(removedHP.reduce((a, b) => a + b, 0) / removedHP.length),
                  removedP10: sortedHP[Math.ceil(0.1 * totals.length) - 1],
                  removedP90: sortedHP[Math.ceil(0.9 * totals.length) - 1],
                }
              : {}),
            defeats,
            effective,
            p10: effectiveSorted[Math.ceil(0.1 * totals.length) - 1],
            p90: effectiveSorted[Math.ceil(0.9 * totals.length) - 1],
            meanDefeats: round(defeats.reduce((a, b) => a + b, 0) / totals.length),
            meanEffective: round(effective.reduce((a, b) => a + b, 0) / totals.length),
          },
        }
      : {}),
    minimum: totals.indexOf(sorted[0]),
    maximum: totals.indexOf(sorted.at(-1)),
    mean: round(mean),
    deviation: round(deviation),
    standardError: round(deviation / Math.sqrt(totals.length)),
    p10: quantile(0.1),
    p50: quantile(0.5),
    p90: quantile(0.9),
    histogram: histogram(totals),
  }
}
