// Monster_AML_Elite01_01. DOTHitCounter is evaluated OnBeforeHit.
// AttackAdd is applied AFTER the attack, once per eligible recipient.
// DOTAim is removed with the underlying Wind Shear and cannot migrate
// to a fresh application between preparation and release.
import { skillInfo } from '../../shared/attacks.js'
import { idOf, seats, statusOf } from './recipients.js'
const wind = (pool) => pool?.threats?.wind ?? pool?.windShear

export function markWind(st, ctx, position, info) {
  const slot = st.field?.slots[position] ?? position
  const affected = []
  for (const i of seats(st, ctx)) {
    const dot = wind(statusOf(st, ctx, i))
    if (!dot || (st.shared.territory != null && st.shared.territory !== i)) continue
    dot.aimedBy = [...new Set([...(dot.aimedBy ?? []), slot])]
    affected.push(idOf(ctx, i))
  }
  info.aimed = affected
}

export function windTargets(st, ctx, p) {
  const slot = st.field?.slots[p] ?? p
  return seats(st, ctx).filter((i) => wind(statusOf(st, ctx, i))?.aimedBy?.includes(slot))
}

export function windSkill(st, ctx, position, move) {
  if (move.id !== 800305004) return move
  const targets = windTargets(st, ctx, position).filter(
    (i) => st.shared.territory == null || st.shared.territory === i,
  )
  return targets.length
    ? { ...move, windTargets: targets }
    : { id: 800305006, target: 'prepare', missed: true }
}

export function registerWind(st, ctx, en, info, seatsHit) {
  const count = seatsHit.filter((i) => wind(statusOf(st, ctx, i))).length
  const [per, duration, max] = skillInfo(800305005).params
  if (count) {
    en.windStacks = Math.min(max, (en.windStacks ?? 0) + count)
    en.windBonus = en.windStacks * per
    en.windUntil = en.turns + duration
  }
  if (en.windStacks) info.windStacks = en.windStacks
}

export function clearWind(en) {
  delete en.windStacks
  delete en.windBonus
  delete en.windUntil
}
