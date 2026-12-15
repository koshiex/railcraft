// Furiae Praetor 4013010, Polis Protector. Monster_W4_Claymore_00_Ability:
// OnStack sets one incoming damage modifier regardless of remaining layers.
// https://hsr.fortoffans.com/monsters/4013010
import { glory } from './nikador.js'
import { targetAt, delay, hitPositions } from './targets.js'

import { loseEnemyHP } from './enemy-health.js'
import { layers, armorDelay, armorCosts } from '../../shared/protection.js'

// 3013010 uses MCommon_SuperArmor, replaced by a vulnerability on break.
export function shellVulnerability(st, ctx, p, initial = false) {
  return ctx.foes[p].cfg.protection === 'shell' &&
    !initial &&
    (ctx.enemyCfg.alwaysBroken || targetAt(st, p).broken)
    ? 0.5
    : 0
}
export function armorMultiplier(st, ctx, p, hit) {
  const protection = ctx.foes[p].cfg.protection
  if (!protection) return 1
  if (protection === 'shell') return shellVulnerability(st, ctx, p, hit?.initialBreak) ? 1 : 0.4
  if (protection === 'embers') return 0.6 + 0.05 * Math.min(8, targetAt(st, p).vesselKills ?? 0)
  if (protection === 'shade')
    return hit &&
      !['break', 'breakStatus', 'elation'].includes(hit.scaling) &&
      !['break', 'superBreak', 'dot', 'elation'].includes(hit.dmgType)
      ? 0.9
      : 1
  const target = targetAt(st, p)
  if (target.titan) return 0.7
  return target.armor ? 0.9 : 1
}

// A multi-hit attack consumes a single layer per actual victim. Expected
// fractions of unrolled bounces alone cannot establish an attack on a slot.
export function damageArmor(st, ctx, i, entry) {
  const broken = []
  const direct = entry.hits.filter((h) => !h.uncertainTarget && !h.additional)
  for (const position of hitPositions({ hits: direct }, ctx.members[i].charId)) {
    const en = targetAt(st, position)
    const protection = ctx.foes[position].cfg.protection
    if (en.armor == null || !armorCosts[protection]) continue
    const intact = en.armor > 0
    if (intact) {
      const loss = en.titan ? glory(st.units[i]) : 1
      en.armor = Math.max(0, en.armor - loss)
      if (en.armor) continue
      delay(en, armorDelay[protection])
      ;(entry.shattered ??= []).push(position)
      if (en.titan) {
        delete en.titan
        entry.titanEnergy = []
      } else broken.push(protection === 'warrior' ? 0.06 : 0.15)
    }
    const cost = armorCosts[protection]
    const amount = loseEnemyHP(st, ctx, position, intact ? cost.crack : cost.exposed, 'armor')
    if (amount && ctx.opts.details) (entry.armorLoss ??= []).push({ position, amount })
  }
  return broken
}

export function restoreArmor(en, protection) {
  if (en.titan || en.armor == null || en.armor === layers[protection] || en.broken || en.defeat) return false
  en.armor = layers[protection]
  return true
}
