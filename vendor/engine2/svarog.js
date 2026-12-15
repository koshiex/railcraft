// Monster_W1_SvarogPart_00, decision flags 1 → 2 → 3.
// A captive is still in the party, but unselectable. MuteSpeed freezes
// the remaining part of the gauge and DisableHealHP prevents recovery.
import { skillInfo } from '../../shared/attacks.js'
import { chooseTargets } from './aggro.js'
import { isSpirit, seats } from './recipients.js'
import { frozenAt } from './equipment.js'
import { extraState, targetAt } from './targets.js'

const wait = { id: 101204003, target: 'prepare' }
const alternate = { id: 101401002, effect: 'delay' }
export function armStep(st, ctx, p, step) {
  if (ctx.summons?.kind !== 'arm' || st.field.slots[0] !== ctx.summons.body) return step
  if (!p) {
    const cd = st.enemy.armCD
    if (cd) delete st.enemy.armCD
    return step.summon === 'arm' && (cd || ctx.enemyCount >= 2) ? alternate : step
  }
  const en = targetAt(st, p)
  const blocked = st.enemy.broken || frozenAt(st, 0) || extraState(st, 0).skipControlledTurn
  const timer = skillInfo(101204007).params[0] + 1
  if (en.overload) return blocked ? wait : { id: 101204006, explode: true }
  if (en.attackTurn > timer) {
    if (blocked) return wait
    en.overload = true
    const released = freeCaptive(st, ctx, en)
    st.enemy.nextAv = st.av
    return { id: 101204007, target: 'prepare', released }
  }
  const squeeze = skillInfo(101204004).params[0]
  if (en.captive != null) return { id: 101204005, prisoner: en.captive, hpScale: squeeze }
  if (blocked || st.shared.territory != null || seats(st, ctx).filter((i) => !isSpirit(i)).length < 2)
    return wait
  const {
    targets: [i],
  } = chooseTargets(st, ctx, { target: 'aggro', position: p, heroesOnly: true })
  en.captive = i
  const hero = st.custom[ctx.members[i].charId]
  const victim = st.units[i]
  hero.abducted = { remaining: Math.max(0, victim.nextAv - st.av) * victim.spdCur }
  if (hero.threats) delete hero.threats.gepardSign
  return { id: 101204004, prisoner: i, hpScale: squeeze }
}
export function freeCaptive(st, ctx, en) {
  if (en.captive == null) return
  const i = en.captive
  const { charId } = ctx.members[i]
  const hero = st.custom[charId]
  const u = st.units[i]
  delete en.captive
  if (hero.abducted) {
    u.nextAv = st.av + hero.abducted.remaining / u.spdCur
    delete hero.abducted
    st.shared.freed = i
  }
  return charId
}
export function lostArm(st, ctx, p) {
  const en = targetAt(st, p)
  if (ctx.foes[p].cfg.attackId !== 1012040) return
  freeCaptive(st, ctx, en)
  st.enemy.armCD = true
}
