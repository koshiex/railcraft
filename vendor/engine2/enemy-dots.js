import { roll } from './random.js'
import { incomingChance, markApplied } from './enemy-effects.js'
import { damagePlan, applyLoss, dismissIfDefeated, attackerMultiplier } from './incoming.js'
import { recipient, identityOf } from './recipients.js'

// 302402005 (Burn) and 802201201 (Wind Shear). NPC ATK is snapshotted,
// while the current recipient DEF, shields and Matrix apply on each tick.
// The stings use one shared 5-layer status, not one per summon.
export function applyEnemyDot(api, key, position = 0) {
  const wind = key === 'windShear'
  const { chance, blocked } = incomingChance(api, {}, key, wind ? 1 : 1.2, wind ? 0.36 : 0.32)
  const success = api.state.rng ? roll(api.state, key + ':' + api.member.charId, chance) : chance > 0
  if (success) {
    markApplied(api, key)
    const stacks = Math.min(5, (api.custom[key]?.stacks ?? 0) + 1)
    api.custom[key] = {
      left: 3,
      level: api.ctx.foes[position].level,
      raw: (wind ? 0.5 : 0.8) * api.ctx.enemyCfg.scriptAttack * attackerMultiplier(api, position),
      ...(wind ? { stacks } : {}),
    }
  }
  return {
    chance,
    success,
    ...(blocked && { blocked }),
    ...(wind ? { stacks: api.custom[key]?.stacks ?? 0 } : {}),
  }
}
export function tickEnemyDot(api, key, pool = api.custom, trigger, keep = false) {
  const dot = pool[key]
  const stats = api.stats()
  const before = api.custom.hpRatio ?? 1
  if (
    key === 'fear' ||
    key === 'outrage' ||
    key === 'sleep' ||
    key === 'strong' ||
    (key === 'stun' && !dot.raw)
  ) {
    if (key === 'sleep') api.custom.hpRatio = Math.min(api.custom.hpLimit ?? 1, before + dot.heal)
    const after = api.custom.hpRatio ?? 1
    if (after > before) delete api.custom.cocoon
    if (!--dot.left) delete pool[key]
    return { before, after, incoming: [], amount: 0, healed: (after - before) * stats.hp, left: dot.left }
  }
  const packets = damagePlan(api.master ?? api, [api.seat ?? api.index], {
    rawDamage: dot.raw * (dot.stacks ?? 1) * (trigger ?? 1),
    level: dot.level,
    energy: 0,
    dot: true,
  })
  const incoming = packets.map((packet) => {
    const target = recipient(api.master ?? api, packet.index)
    const hpBefore = target.custom.hpRatio ?? 1
    applyLoss(target, packet)
    dismissIfDefeated(target)
    return {
      ...identityOf(target),
      hpBefore,
      maxHp: packet.maxHp,
      hpAfter: target.custom.hpRatio ?? 1,
      damage: packet.damage,
    }
  })
  const after = api.custom.hpRatio ?? 1
  const left = keep ? dot.left : trigger ? 0 : --dot.left
  if (!left) delete pool[key]
  return {
    before,
    after,
    ...(trigger ? { trigger } : {}),
    ...(dot.stacks ? { stacks: dot.stacks } : {}),
    amount: stats.hp * (before - after),
    left,
    incoming,
  }
}
