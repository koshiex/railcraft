// Status-only skills have SPHitBase in the table but no direct attack
// task. Neither counters nor hit-energy hooks should run for them.
import { chooseTargets } from './aggro.js'
import { inflict } from './enemy-effects.js'
import { identityOf, recipient, seats, statusOf } from './recipients.js'
import { uniform } from './random.js'
import { targetAt } from './targets.js'

const periodic = new Set(['bleed', 'wind', 'shock', 'burn', 'presentWind', 'presentShock'])
export const isPeriodic = (k) => periodic.has(k)

function afflictions(status) {
  const sources = []
  for (const key of ['samBurn', 'windShear']) if (status[key]) sources.push([key, status])
  for (const key of Object.keys(status.threats ?? {}))
    if (isPeriodic(key)) sources.push([key, status.threats])
  return sources
}
export function activeDots(st, ctx) {
  return seats(st, ctx).some((i) => afflictions(statusOf(st, ctx, i)).length)
}

export function statusAction(api, step, entry) {
  const { state: st, ctx } = api
  const info = entry.enemyMove
  const { targets } = chooseTargets(st, ctx, { target: step.curse, position: entry.position })
  const hit = { id: info.id, position: entry.position, strength: info.strength }
  info.afflicted = targets.map((j, n) => {
    const target = recipient(api, j)
    if (step.choose) {
      const index = st.rng
        ? Math.floor(uniform(st, 'enemy:present') * step.effect.length)
        : n % step.effect.length
      hit.effect = step.effect[index]
    } else hit.effect = step.effect
    return { ...identityOf(target), effects: inflict(target, hit, true) }
  })
}

export function detonateStatuses(api, ratio, tick) {
  const { state: st, ctx } = api
  for (const i of seats(st, ctx)) {
    if (st.shared.territory != null && st.shared.territory !== i) continue
    const target = recipient(api, i)
    for (const [k, pool] of afflictions(target.custom)) {
      if (!pool[k]) continue
      if (target.master && target.custom !== target.master.custom.sprite) break
      tick(target, k, pool, 'affliction', ratio)
    }
  }
}

// Spectral Envoy monitors the party, including attacks by other enemies.
// Preserve the original victim if the control was cleansed before Skill04.
export function afterStruck(api, seat, hit) {
  const conditions = api.custom.threats
  if (!conditions) return
  const { ctx, state: st } = api
  if (hit.id === 201302004) delete conditions.strong
  if (!conditions.reverberation) return
  const ratio = conditions.reverberation.shakeDelay ?? 0.7
  delete conditions.reverberation
  const [effect] = inflict(
    api,
    { ...hit, position: hit.position ?? 0, effect: { kind: 'strong', turns: 1, delay: ratio, fixed: true } },
    true,
  )
  if (effect.success)
    for (let p = 0; p < ctx.enemyCount; p++) {
      if (ctx.foes[p].cfg.attackId !== 2013020) continue
      const en = targetAt(st, p)
      if (!en.defeat && !en.broken) en.mandate ??= seat
    }
  return effect
}
export function mandated(st, ctx, en, step) {
  const i = en.mandate
  if (i == null) return step
  delete en.mandate
  if (!seats(st, ctx).includes(i)) return step
  return statusOf(st, ctx, i).threats?.strong
    ? { id: 201302004, scale: 6, hits: 5, force: i }
    : { id: 201302006, hits: 4, force: i }
}
