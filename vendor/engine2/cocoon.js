// https://hsr.keqingmains.com/castorice/
// https://ol.3dmgame.com/gl/301868_4.html
import { drainSprite } from './health.js'

// Skill 1140703. The dragon intercepts lethal overflow before the Limbo
// queue, unlike Mooncocoon. Damage has already passed DEF and shields and
// the hero's actual loss (down to 1 HP) has already fed Netherwing.
export function protectByNetherwing(api, victims) {
  const i = api.findMember('1407')
  if (i < 0) return
  const owner = api.forUnit(i)
  const dragon = owner.custom.sprite
  if (dragon?.kind !== 'netherwing' || dragon.hpRatio <= 0) return
  const pet = { i, kind: dragon.kind, pool: dragon, max: dragon.flat }
  const [ratio] = owner.member.ch.memory[3]
  for (const { target, hit } of victims) {
    if (hit.rescue || hit.damage.cocoonExpired) continue
    // Simultaneous victims are processed in party order. A depleted
    // dragon leaves subsequent victims to their ordinary rescue effects.
    if (dragon.hpRatio <= 0) break
    const before = hit.hpBefore * (hit.maxHp ?? target.stats().hp)
    const excess = Math.max(0, hit.damage.taken - Math.max(0, before - 1))
    const dragonLoss = drainSprite(owner, pet, (excess * ratio) / pet.max)
    if (dragon.hpRatio <= 0) dragon.depleted = true
    const hpRatio = target.custom.hpRatio
    hit.rescue = { source: '1407', hpRatio, hp: hpRatio * target.stats().hp, dragonLoss }
  }
}

// GlobalSkill 140703 uses a single insertion shared by the recipients of
// one action. SetHP(1) does not trigger healing, cleansing or Newbud.
export function protectByCocoon(api, victims) {
  if (api.shared.cocoonUsed) {
    // A repeat killing blow is fatal even before the turn deadline.
    for (const { target, hit } of victims) if (!hit.rescue) delete target.custom.cocoon
    return
  }
  if (!api.ctx.opts.castorice && api.findMember('1407') < 0) return
  for (const { target, hit } of victims) {
    if (hit.rescue || hit.damage.cocoonExpired) continue
    api.shared.cocoonUsed = true
    target.custom.cocoon = 2
    const hpRatio = 1 / target.stats().hp
    target.custom.hpRatio = hpRatio
    hit.rescue = { source: '1407', hpRatio, hp: 1, cocoon: true }
  }
}

// DeathTime checks OnPhase1 only. Real HP recovery or a new shield
// removes the mark independently, so an expired mark is never retried.
export function tickCocoon(api) {
  if (!api.custom.cocoon || --api.custom.cocoon > 0) return false
  delete api.custom.cocoon
  return true
}
