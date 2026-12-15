// Monster_W4_Theoroi_00_Reversion (404401003 / 404401008).
// https://www.hoyolab.com/article/40667104
// This one-turn grant is not an attack packet and never receives ERR.
// The rollback point includes the direct energy from the preceding hit.
import { absorb } from './barriers.js'
import { consumeHp } from './health.js'
import { freeControl } from './enemy-effects.js'
import { ultimateCost } from './telemetry.js'

function setGauge(api, value) {
  const c = api.custom
  if (api.member.charId === '1308') {
    if (value > c.dreams) c.knots[0] += value - c.dreams
    else {
      let remove = c.dreams - value
      for (let k = 0; k < c.knots.length && remove > 0; k++) {
        const n = Math.min(remove, c.knots[k])
        c.knots[k] -= n
        remove -= n
      }
    }
    c.dreams = value
  }
  if (api.member.charId === '1506') {
    c.hidden = value
    api.member.hooks.onGaugeReset?.(api)
  }
  api.setEnergy(value)
}

export function grantAntinomy(api) {
  if (api.master) return
  const { unit, member, custom } = api
  freeControl(api)
  unit.nextAv = api.av()
  const count = (unit.custom.reversion ??= { grants: 0, used: 0, expired: 0, added: 0 })
  const before = unit.energy
  const maximum = member.ultResource === 'custom' ? ultimateCost(member, custom) : member.energyMax
  const added = Math.max(0, maximum - before)
  unit.custom.antinomy ??= { before }
  if (added > 0) setGauge(api, before + added)
  count.grants++
  count.added += added
  return { before, added }
}
export function useAntinomy(api) {
  const { unit, custom } = api
  delete unit.custom.antinomy
  unit.custom.reversion.used++
  const hp = api.stats().hp
  const packet = { damage: { taken: hp * 0.5 }, ratio: 0.5 }
  absorb(api, packet)
  const before = custom.hpRatio ?? 1
  consumeHp(api, api.index, packet.ratio)
  return { paid: (before - (custom.hpRatio ?? 1)) * hp, absorbed: packet.damage.absorbed ?? 0 }
}
export function expireAntinomy(api) {
  const { unit } = api
  setGauge(api, unit.custom.antinomy.before)
  unit.custom.reversion.expired++
  delete unit.custom.antinomy
}
