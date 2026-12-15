// Target-specific caps and shields act on resolved shares. Apply them
// after crit/target sampling, before damage certificates or kill credit.
import { tombDamage } from './captivity.js'
import { statueDamage, blockTarget } from './statue-defense.js'
import { broodDamage, broodProtected } from './brood.js'
import { beaconFactor } from './beacon.js'

export function adjustDamage(st, ctx, type, damage, hit, result, entry) {
  if (ctx.hasDream) damage = tombDamage(st, ctx, type, damage, hit, result, entry)
  if (ctx.hasBrood) damage = broodDamage(st, ctx, type, damage, hit, result, entry)
  if (ctx.hasBarriers) damage = statueDamage(st, ctx, type, damage, hit, result, entry)
  return damage
}

export function preventBreak(st, ctx, entry, p) {
  return (
    (ctx.hasBeacon && beaconFactor(st, ctx) < 1) ||
    (ctx.hasBrood && broodProtected(st, ctx, p)) ||
    (ctx.hasBarriers && blockTarget(st, ctx, entry, p))
  )
}
