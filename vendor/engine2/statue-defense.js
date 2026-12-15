import { targetAt } from './targets.js'
import { blockWithStatue } from './statues.js'

// Gepard (210030204) and Argenti's statue (220230203) both use
// BlockDamageExcludeDot and MuteBreak until OnAfterBeingAttacked.
// 100402003 targets AllTeammate, excluding the caster.
// https://honkai-star-rail.fandom.com/wiki/Gepard_(Boss)
export function protectOthers(st, ctx, position, info) {
  const protectedSlots = []
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (p === position || en.defeat) continue
    en.statueBarrier = true
    protectedSlots.push(st.field?.slots[p] ?? p)
  }
  if (protectedSlots.length) info.barriers = protectedSlots
}

// A barrier blocks one complete attack. Preserve the other
// recipients of a blast or an AoE, including their original damage.
// https://news.17173.com/content/06042024/001203390.shtml
export function blockTarget(st, ctx, entry, p) {
  if (!ctx.hasBarriers || !entry) return false
  const target = targetAt(st, p)
  const slot = st.field?.slots[p] ?? p
  if (!blockWithStatue(target, entry, slot)) return false
  if (!(entry.barriers ??= []).includes(slot)) entry.barriers.push(slot)
  return true
}
export function statueDamage(st, ctx, type, damage, hit, result, entry) {
  if (type === 'dot' || !(damage > 0) || !entry) return damage
  const positions = result?.positions
  if (positions) {
    const amounts = positions.map((p, i) => {
      const v = result.portions[i]
      return v > 0 && blockTarget(st, ctx, entry, p) ? 0 : v
    })
    const ratio = amounts.reduce((a, b) => a + b, 0)
    if (ratio >= 1 - 1e-12) return damage
    // If every target blocked the attack, its zero damage retains the
    // original identities for the action inspector and hit callbacks.
    if (ratio > 0) result.portions = amounts.map((v) => v / ratio)
    damage *= ratio
  } else {
    if (!blockTarget(st, ctx, entry, hit?.position ?? 0)) return damage
    damage = 0
  }
  if (result) {
    if (result.total != null) result.total = damage
    if (result.per != null) result.per = damage / (result.targets || 1)
    delete result.factors
  }
  return damage
}

export function stripStatue(st, ctx, actor, rs, entry) {
  const single = (actor === '1106' || actor === '1111') && rs.slot === 'skill'
  if (!single && !(actor === '1203' && rs.slot === 'ult')) return
  for (let p = 0; p < (single ? 1 : ctx.enemyCount); p++) {
    const en = targetAt(st, p)
    // MonsterStatusConfig 220230203, 230240101 and 230240102
    // are all dispellable. When more than one is present, prefer the
    // barrier, then the empowered state, then the damage boost.
    const slot = st.field?.slots[p] ?? p
    if (en.statueBarrier) {
      delete en.statueBarrier
      ;(entry.dispelled ??= []).push(slot)
    } else if (en.statuePower) {
      delete en.statuePower
      ;(entry.stripped ??= []).push({ slot, effect: 'power' })
    } else if (en.statueBonus) {
      delete en.statueBonus
      delete en.statueTurns
      ;(entry.stripped ??= []).push({ slot, effect: 'bonus' })
    } else if (
      ctx.hasMara &&
      ctx.foes[p].cfg.attackId === 2022010 &&
      !en.reborn &&
      !en.rebirthRemoved &&
      !en.defeat
    ) {
      en.rebirthRemoved = true
      ;(entry.stripped ??= []).push({ slot, effect: 'rebirth' })
    }
  }
}
