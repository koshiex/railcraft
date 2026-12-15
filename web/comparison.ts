import { firstLethal } from '../shared/objective.js'
import type { Report } from './domain'

type Point = { av: number; cycle: number; damage: number }
// Discard the per-hit receipts when comparing many stored profiles.
export function summarize(r: Report) {
  const points: Point[] = []
  let damage = 0
  for (const e of r.timeline) {
    if (e.damage <= 0) continue
    damage += e.damage
    points.push({ av: e.av, cycle: e.cycle, damage })
  }
  const { total, totalAV, dpav, cycles, byMember, rotation, breaks, panels } = r
  return {
    total,
    totalAV,
    dpav,
    cycles,
    byMember,
    firstLethal: firstLethal(byMember ?? []),
    stoppedAt: r.stoppedAt,
    dreamWipe: r.dreamWipe,
    rotation,
    breaks,
    panels,
    points,
    turbulence: r.turbulence,
    reinforcements: r.reinforcements,
    reachedAt: r.reachedAt,
    spentCycles: r.spentCycles,
  }
}
export type Summary = ReturnType<typeof summarize>
export function reach(r: Summary, threshold: number) {
  return r.points.find((x) => x.damage + 1e-8 >= threshold)
}
export function compareMembers(a: Summary, b: Summary) {
  const heroes = new Set([...b.byMember, ...a.byMember].map((x) => x.charId))
  return Array.from(heroes, (charId) => {
    const beforeIndex = a.byMember.findIndex((m) => m.charId === charId)
    const afterIndex = b.byMember.findIndex((m) => m.charId === charId)
    const before = a.byMember[beforeIndex]
    const after = b.byMember[afterIndex]
    return {
      charId,
      beforeIndex,
      afterIndex,
      before,
      after,
      delta: (after?.damage ?? 0) - (before?.damage ?? 0),
    }
  })
}
