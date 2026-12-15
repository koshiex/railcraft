import { recipientDebuffs } from './equipment.js'
import { spriteEffects } from './sprite-buffs.js'

// Read the actual thresholds used by ultReady. Some resources deliberately
// allow saving a second ultimate or overflow above the cost of one cast.
export function ultimateCost(m, custom = {}) {
  switch (m.charId) {
    case '1308':
      return 9
    case '1220':
      return m.skills.talent.params[2]
    case '1408':
      return m.skills.ult.params[1]
    case '1415':
      return m.skills.ult.params[custom.sprite ? 3 : 1]
    case '1506':
      return m.skills.talent.params[0]
    case '1511':
      return m.skills.ult.params[0]
    default:
      return m.ch.ultCost ?? m.energyMax
  }
}
export function resource(m, custom) {
  const cost = ultimateCost(m)
  const max = custom?.resourceMax ?? (m.energyMax < Number.MAX_SAFE_INTEGER ? m.energyMax : null)
  return {
    cost,
    max,
    special: m.ultResource === 'custom',
    nextCost: m.charId === '1415' ? m.skills.ult.params[3] : undefined,
  }
}

const statKeys = [
  'hp',
  'atk',
  'def',
  'spd',
  'critRate',
  'critDmg',
  'breakEffect',
  'elementDmg',
  'energyRegen',
  'effectHitRate',
  'effectRes',
  'outgoingHeal',
  'elation',
]
const reported =
  /^(?:hp|hpPct|atk|atkPct|def|defPct|spd|spdPct|critRate|critDmg|breakEffect|dmgBonus|energyRegen|effectHitRate|effectRes|outgoingHeal|elation|defIgnore|resShred|defShred|vuln|slow|breakEfficiency|superBreak|amplification|trueRatio)(?:_[a-zA-Z]+)?$/
const trim = (n) => Math.round(n * 1e6) / 1e6
// Copy numeric values, never expose references to a branch's mutable buffs.
export function snapshot(api, sp, energy, memo = false) {
  const s = api.stats(undefined, memo)
  const stats = Object.fromEntries(statKeys.map((k) => [k, trim(s[k] ?? 0)]))
  const effects = []
  function collect(buffs, enemy) {
    for (const b of buffs) {
      if (!b.stacks || !b.value || !reported.test(b.stat)) continue
      effects.push({
        stat: b.stat,
        value: trim(b.value * b.stacks),
        stacks: b.stacks,
        remaining: b.remaining,
        enemy,
        source: api.ctx.members[b.src]?.charId ?? null,
      })
    }
  }
  collect(memo ? spriteEffects(api.state, api.ctx, api.index) : api.unit.buffs, false)
  if (s.spriteOverflow) collect([s.spriteOverflow], false)
  collect(recipientDebuffs(api.state, 0), true)
  return {
    ...(memo ? { memo: true } : {}),
    stats,
    effects,
    energy: trim(energy),
    sp,
    hpRatio: trim(api.custom.hpRatio ?? 1),
    ...(api.custom.hpLimit != null ? { hpLimit: trim(api.custom.hpLimit) } : {}),
    cost: ultimateCost(api.member, api.custom),
  }
}
