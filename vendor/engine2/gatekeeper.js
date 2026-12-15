// W2_Mecha03_00 Ability: one layer for damaging Skill/Ultra casts
// anywhere on the team. Breaking or disabling the observer cancels it.
// https://honkai-star-rail.fandom.com/wiki/Aurumaton_Gatekeeper
import { frozenAt } from './equipment.js'
import { extraState, targetAt } from './targets.js'
import { plans } from '../../shared/enemy-plans.js'
import { skillInfo } from '../../shared/attacks.js'
import { summonGroup } from './enemy-actions.js'

function watching(st, ctx, p) {
  const en = targetAt(st, p)
  return (
    ctx.foes[p].cfg.attackId === 2013010 &&
    !en.sanctionTurns &&
    !en.broken &&
    !en.defeat &&
    !extraState(st, p).breakControl &&
    !frozenAt(st, p)
  )
}
export function observers(st, ctx) {
  let mask = 0
  for (let p = 0; p < ctx.enemyCount; p++) if (watching(st, ctx, p)) mask |= 1 << p
  return mask
}
function charge(en, own) {
  if (en.sanctionCharge >= 3) return
  en.sanctionCharge = (en.sanctionCharge ?? 0) + 1
  if (en.sanctionCharge === 3) en.sanctionOwn = own
}
export function afterSkill(st, ctx, mask, entry) {
  if (!entry.hits.some((h) => h.charId === entry.charId)) return
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (!(mask & (1 << p)) || !watching(st, ctx, p)) continue
    const en = targetAt(st, p)
    charge(en, false)
    ;(entry.sanctions ??= []).push({ position: st.field?.slots[p] ?? p, charge: en.sanctionCharge })
  }
}
export function dread(en, entry) {
  charge(en, true)
  entry.enemyMove.charge = en.sanctionCharge
}
export function admit(st, ctx, refresh, finish, arrive) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.sanctionCharge !== 3 || !watching(st, ctx, p)) continue
    const step = plans[2013010].sanction
    const { name } = skillInfo(step.id)
    // A skill on the player's turn cuts the remaining interval to zero.
    // Dread fills the gauge during the enemy's own turn. Its clock restarts.
    en.sanctionTurns = 2
    refresh(st, ctx, p)
    if (!en.sanctionOwn) en.nextAv = st.av
    finish(st, ctx, {
      action: 'enemy',
      actor: ctx.foes[p].cfg.name,
      position: p,
      charId: null,
      av: Math.round(st.av * 100) / 100,
      extraAction: true,
      skillName: name,
      damage: 0,
      hits: [],
      enemyMove: {
        id: step.id,
        attackId: 2013010,
        target: 'prepare',
        strength: 0,
        energy: 0,
        sanction: 2,
        advanced: !en.sanctionOwn,
      },
    })
    const change = summonGroup(st, ctx, step, p)
    if (change) arrive(st, ctx, change)
    delete en.sanctionCharge
    delete en.sanctionOwn
  }
}
export function discharge(st, ctx, en, refresh) {
  if (--en.sanctionTurns > 0) return
  delete en.sanctionTurns
  refresh(st, ctx, en.position ?? 0)
}
