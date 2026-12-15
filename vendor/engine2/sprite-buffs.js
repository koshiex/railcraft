// https://hsr.keqingmains.com/misc/memosprite-mechanics/
// This is a second recipient, not a second copy of all equipment. Start
// from the same out-of-combat panel. Team auras and explicit shared
// effects continue to use the master's list. A few effects are applied
// separately to a sprite that is already present and have their own clock.
const independent = new Set([
  'sun:skill',
  'sun:beatified',
  'sun:talent',
  'sun:sacerdos',
  'sun:hymn',
  'sun:tech',
  'sun:e1',
  'sun:e2',
  'hero:crit',
  'messenger',
  'watchmaker',
])
const personal = new Set([
  'relic:314:set2:1',
  'relic:316:set2:1',
  'relic:327:set2:1',
  'pioneer',
  'longevous',
  'hero:spd',
  'sun:summon',
  'sun:overflow',
  'differentiator',
  'champion',
  'waves:atk',
  'sacerdos',
  'tingyun:benediction',
  'tingyun:speed',
  'dan:bond',
  'dan:e1',
  'dan:e4',
  'dan:e6',
  'dan:ode',
  'march:shifu',
  'march:cd',
  'march:be',
  'bronya:march',
])
// Breaking the master's shield cannot remove the sprite's shield. An
// existing sprite receives a separate grant, with its own stack cap.
const barriers = new Set([
  'avent:wager',
  'avent:res',
  'avent:e1',
  'dan:shield',
  'gepard:shield',
  'firemc:shield',
])
export function applySpriteEffect(sprite, effect, buff, duration, active) {
  const key = effect.key
  if (!independent.has(key) && !(active && barriers.has(key))) {
    if (
      (active && (effect.stat === 'shield' || key?.startsWith('incoming:'))) ||
      effect.target === 'ally' ||
      personal.has(key) ||
      (effect.target !== 'team' && (key === 'sparkle:dream' || key === 'sparkle:pen'))
    )
      buff.masterOnly = true
    return
  }
  buff.masterOnly = true
  if (!sprite) return
  const list = (sprite.buffs ??= [])
  const old = list.find((b) => b.key === key)
  const stacks = Math.min(buff.maxStacks, (old?.stacks ?? 0) + 1)
  const remaining = duration == null ? null : Math.max(duration, old?.remaining ?? 0)
  const value = key === 'sun:e1' ? 0.4 : (effect.spriteValue ?? buff.value)
  // Receivers can have different stacks or remaining turns even if the
  // same ability refreshed both of them.
  const next = { ...buff, masterOnly: false, stacks, value, remaining, appliedIn: -1 }
  if (old) Object.assign(old, next)
  else list.push(next)
}

export function spriteEffects(st, ctx, index) {
  const member = ctx.members[index]
  const sprite = st.custom[member.charId]?.sprite
  const effects = st.units[index].buffs.filter((b) => !b.masterOnly)
  if (sprite?.buffs) effects.push(...sprite.buffs)
  if (member.spriteAura) effects.push(member.spriteAura)
  return effects
}

export function removeSpriteEffect(sprite, key) {
  if (!sprite?.buffs || !independent.has(key)) return
  sprite.buffs = sprite.buffs.filter((b) => b.key !== key)
}

// Explicitly shared wearer conditions in the live equipment table.
// Thresholds refer to the wearer, even when the recipient is a sprite.
const shared = new Set(['relic:319:set2:1', 'relic:320:set2:1', 'relic:321:set2:0'])
export const spriteGear = (effect) => effect.team || shared.has(effect.key)

export function spriteOverflow(st, ctx, index, stats) {
  if (stats.critRate <= 1) return
  const sprite = st.custom[ctx.members[index].charId]?.sprite
  const talent = sprite?.buffs?.find((b) => b.key === 'sun:talent')
  if (talent && ctx.members[talent.src].eidolon >= 6) {
    const value = 2 * (stats.critRate - 1)
    stats.critDmg += value
    stats.bag.critDmg = (stats.bag.critDmg ?? 0) + value
    stats.spriteOverflow = { src: talent.src, stat: 'critDmg', value, stacks: 1, remaining: talent.remaining }
  }
}
