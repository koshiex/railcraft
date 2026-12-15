// Stellaron Hunter Sam (3024020). Fixed 4.7 sources and exceptions in NOTICE.
// Keep each field on the enemy, not the shared stage or a character. Distances
// are rescaled by refreshEnemySpeed when the speed modifier starts or ends.
import { delay, openExo } from './targets.js'
import { loseEnemyHP } from './enemy-health.js'

export function scriptedSam(ctx) {
  return (
    ctx.enemyCount === 1 &&
    ctx.enemyCfg.behavior === 'sam' &&
    ctx.enemyCfg.allowBreak !== false &&
    !ctx.enemyCfg.alwaysBroken
  )
}
export function protectedSam(st, ctx) {
  return scriptedSam(ctx) && !st.enemy.samEnergy && !st.enemy.samWindow
}
export function samTurn(st) {
  const en = st.enemy
  let skills
  switch (en.samStep) {
    case 1:
      en.samEnergy = 5
      en.samStep = 2
      skills = [4, 2]
      break
    case 2:
      en.samStep = 3
      skills = [1, 5]
      break
    case 3:
      en.samStep = 2
      skills = [3, 2]
      break
    default:
      en.samStep = 1
      skills = [2]
  }
  return skills
}
export function paySamHP(st, ctx, skills) {
  if (st.enemy.samEnergy) for (const n of skills) loseEnemyHP(st, ctx, 0, n === 4 ? 0.03 : 0.01)
}

// Skill04 does not hit the party. A pair including it has a single blast.
export function samHit(id, enhanced) {
  switch (id) {
    case 1:
      return { target: 'aggro', scale: 2 }
    case 2:
      return { target: 'blast', scale: enhanced ? 2.4 : 2.2, adjacent: 1.6 }
    case 3:
      return { target: 'all', scale: 1.8 }
    case 5:
      return { target: 'all', scale: 2.7, burn: enhanced }
  }
}
export function samLoss(ctx, stats, scale) {
  return fraction(ctx.enemyLevel, ctx.enemyCfg.scriptAttack * scale, stats)
}
function fraction(level, raw, stats) {
  const a = 200 + level * 10
  return (raw * (a / (a + Math.max(stats.def, 0)))) / stats.hp
}
// Damage already includes defense, RES, crit and vulnerability. No second
// defense pass. One extra packet even when the paid attack has several hits.
export function paidDamage(entry, charId) {
  let amount = 0
  for (const h of entry.hits)
    if (h.charId === charId && !h.additional && ['basic', 'skill', 'ult', 'fua', 'memo'].includes(h.type))
      amount += h.dmg
  return amount
}

export function afterSamAttack(st, ctx, entry, spent) {
  const en = st.enemy
  if (!en.samEnergy || en.defeat) return
  en.samEnergy = Math.max(0, en.samEnergy - spent)
  if (en.samEnergy && !en.broken) return
  entry.sam = { ...entry.sam, end: en.broken ? 'break' : 'energy', restored: ctx.battle.maxSP - st.sp }
  st.sp = ctx.battle.maxSP
  en.samEnergy = 0
  en.samStep = 0
  en.samWindow = true
  if (!en.broken) {
    // TriggerStanceCountDown with IgnoreMuteBreak. Do not award a party
    // member a personal elemental break, energy or an invented Burn.
    en.toughness = 0
    en.broken = true
    en.breaks++
    openExo(st, ctx)
    delay(en, 0.25)
  }
}

export function samTrace(en, entry) {
  entry.sam = {
    mode: en.samEnergy ? 'burning' : en.samWindow ? 'open' : 'guard',
    energy: en.samEnergy ?? 0,
    spd: en.spdCur,
    selfLoss: en.allSelfLoss ?? 0,
    ...entry.sam,
  }
}
