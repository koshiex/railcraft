import { seats, buffsOf } from './recipients.js'
import { pickParams } from './effects.js'

// Shield Effect changes the amount granted. Stackable caps use the
// unboosted skill and the caster's current DEF / ATK at application.
// https://www.gamersky.com/handbook/202411/1847114.shtml
export function strength(api, base) {
  const lc = api.member.member.lightcone
  const cone =
    lc?.id === '21053' ? pickParams(api.ctx.data.lightcones[lc.id].params, lc.superimposition)[0] : 0
  return base * (1 + api.member.shieldBonus + cone)
}
export function barrierHP(unit) {
  let value = 0
  for (const b of unit.buffs) if (b.stat === 'shield') value = Math.max(value, b.value)
  return value
}

export function shieldTargets(api) {
  return api.shared.territory == null ? seats(api.state, api.ctx) : [api.shared.territory]
}
export const shieldsAt = (api, i) => buffsOf(api.state, api.ctx, i)

// Different shields overlap. A 1000 hit on 1200 and 800 leaves 200,
// not 1000. Do not count the same prevented damage twice.
export function absorb(api, packet) {
  const { damage } = packet
  absorbPersonal(api, packet)
  const before = api.shared?.collectiveShield
  if (!(before > 0)) return
  // The display effect is on every ally, but the reserve belongs to the
  // team. Where both pools exist, spend personal shields first (model).
  const absorbed = Math.min(before, damage.taken)
  const after = (api.shared.collectiveShield = before - absorbed)
  damage.collective = { before, absorbed, after }
  damage.shieldBefore = (damage.shieldBefore ?? 0) + before
  damage.absorbed = (damage.absorbed ?? 0) + absorbed
  damage.shieldAfter = (damage.shieldAfter ?? 0) + after
  damage.taken -= absorbed
  packet.ratio = damage.taken / api.stats().hp
}
function absorbPersonal(api, packet) {
  const { damage } = packet
  const before = barrierHP(api.unit)
  if (!before) return
  const amount = damage.taken
  damage.shieldBefore = before
  damage.absorbed = Math.min(amount, before)
  damage.shieldAfter = before - damage.absorbed
  if (amount === 0) return
  for (const b of api.unit.buffs.slice()) {
    if (b.stat !== 'shield') continue
    b.value -= amount
    if (b.value > 1e-9) continue
    api.removeBuff(b.key)
    if (b.key === 'avent:wager') {
      api.removeBuff('avent:res')
      api.removeBuff('avent:e1')
    }
  }
  damage.taken = Math.max(0, amount - damage.absorbed)
  packet.ratio = damage.taken / api.stats().hp
}
