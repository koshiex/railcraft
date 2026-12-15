// First movement, 3025010: Monster_W3_Sunday_00 and SundayPart_00.
// https://news.17173.com/z/xqtd/content/05172024/221532674.shtml
import { attackStrength, skillInfo } from '../../shared/attacks.js'
import { arriveFollowers } from './elimination.js'
import { frozenAt } from './equipment.js'
import { hpLost } from './enemy-health.js'

// One team-wide resource, proportional to the conductor’s base ATK.
// The stack modifier adds to the unspent balance, not the original cap.
export function addChoirLayer(st, foe, entry) {
  const before = st.shared.collectiveShield ?? 0
  const added = skillInfo(302501014).params[3] * attackStrength(foe)
  const after = (st.shared.collectiveShield = before + added)
  if (entry) {
    const previous = entry.choirShield
    entry.choirShield = {
      before: previous?.before ?? before,
      added: (previous?.added ?? 0) + added,
      after,
      layers: (previous?.layers ?? 0) + 1,
    }
  }
}
export function openChoir(st, ctx) {
  const group = ctx.summons
  if (group?.kind !== 'choir' || st.field.slots[0] !== group.body) return
  const incoming = group.def.delays.map((delay, index) => ({
    slot: group.body + index + 1,
    position: index + 1,
    delay,
  }))
  const arrivals = arriveFollowers(st, ctx, incoming)
  for (const item of arrivals) item.sharedWith = group.body
  st.enemy.poolDamage = 0
  for (const en of st.enemy.sides) {
    // The Echo shares the body's HP even when an entry passive has
    // already occupied part of the bar. It has no second debt.
    en.sharedWith = group.body
    delete en.debt
    delete en.entryLoss
    delete en.allEntries
  }
  return { incoming, arrivals, skillName: skillInfo(302501014).name }
}

export function perform(st, step, entry) {
  const available = st.enemy.sides.filter(
    (en) => !en.defeat && !en.broken && !frozenAt(st, en.position) && !en.skipControlledTurn,
  )
  const n = available.length
  entry.singers = n
  if (!n) return { id: 302501007, target: 'prepare' }
  const [perVoice] = skillInfo(step.id).params
  return { ...step, hits: n + 1, scale: n * perVoice }
}

// Use the union of actual hit recipients for a single health debit. A
// lethal AoE shares the remaining HP proportionally, independent of array
// ordering. Only the common body grants a defeat and kill Energy.
export function creditChoir(st, ctx, actor, type) {
  const body = st.enemy
  const targets = [body, ...body.sides]
  let amount = 0
  for (const en of targets) amount += en.damage - (en.tracked ?? 0)
  const hp = ctx.foes[0].cfg.maxHp
  const direct = body.damage - (body.tracked ?? 0)
  const before = hpLost(body) - direct
  const effective = body.defeat ? 0 : Math.min(amount, Math.max(0, hp - before))
  const ratio = amount > 0 ? effective / amount : 0
  for (const en of targets) {
    en.effective = (en.effective ?? 0) + (en.damage - (en.tracked ?? 0)) * ratio
    en.tracked = en.damage
  }
  body.poolDamage += amount - direct
  if (actor != null && body.debt != null) body.debt = Math.min(hp, body.debt + ctx.debt.rate * effective)
  if (!body.defeat && hpLost(body) >= hp - 1e-8) {
    const reason =
      actor == null ? { code: 'turbulence' } : (st._source ?? { code: type === 'dot' ? 'DoT' : 'trigger' })
    body.defeat = { actor, type, position: 0, ...reason }
    ;(st.shared.defeated ??= []).push(0)
  }
  st.shared.hpDamage = (st.shared.hpDamage ?? 0) + effective
  return { effectiveDamage: effective, effectiveMain: direct * ratio }
}
