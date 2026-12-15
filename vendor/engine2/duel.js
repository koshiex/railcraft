// Monster_W4_Claymore_01_Skill02_DeadLock. The duel belongs to a
// formation slot, never to the current focus. Only one can run per side.
// https://honkai-star-rail.fandom.com/wiki/Black_Tide%27s_Champion
import { skillInfo } from '../../shared/attacks.js'
import { blast } from '../../shared/moves.js'
import { counterSkill, targetAt } from './targets.js'
import { petTimer } from './recipients.js'

const params = () => skillInfo(403302002).params
export function duelPosition(st) {
  const slot = st.shared.duel.slot
  return st.field ? st.field.slots.indexOf(slot) : slot
}
export function duelPlan(st, en, plan) {
  if (st.shared.duel && plan[0].id === 403302002) {
    // Another champion is fighting. Stay on flag 2 and wait.
    en.attackTurn = 1
    return [blast(403302001)]
  }
  return plan
}

// Memosprites have separate action clocks and their own Morale stacks.
// Their initial SPD can be inherited from a fraction of the hero's panel.
export function duelTimerBonus(api, id) {
  const pet = api.custom.sprite
  if (!pet || api.shared.duel?.hero !== api.index || !id || id !== petTimer(pet, api.index)) return 0
  const p = api.skillOf('talent').params
  const base =
    pet.kind === 'garmentmaker'
      ? api.member.panel.spd * p[3]
      : pet.kind === 'songbirds'
        ? api.member.panel.spd * p[1]
        : pet.kind === 'mem'
          ? p[0]
          : p[3]
  return base * params()[3]
}
function setTimer(api, starting) {
  const pet = api.custom.sprite
  if (!pet) return
  const id = petTimer(pet, api.index)
  const timer = id && api.state.timers.find((t) => t.id === id)
  if (!timer) return
  const value = duelTimerBonus(api, id)
  // setTimerSpd adds the duel bonus if active. The state is still active
  // when the bonus is measured at the end, so apply the inverse explicitly.
  const speed = timer.spd + (starting ? 1 : -1) * value
  timer.nextAv = api.state.av + ((timer.nextAv - api.state.av) * timer.spd) / speed
  timer.spd = speed
}
function receipt(api, kind) {
  const { hero, limit, left, enemyStacks, stacks } = api.shared.duel
  return { kind, charId: api.ctx.members[hero].charId, limit, left, enemyStacks, stacks }
}

export function challenge(api, position, entry, refresh) {
  const { state: st, ctx } = api
  const en = targetAt(st, position)
  const [fraction, , haste] = params()
  const limit = ctx.foes[position].cfg.maxHp ? ctx.foes[position].cfg.maxHp * fraction : null
  st.shared.duel = {
    slot: st.field?.slots[position] ?? position,
    hero: en.aim,
    limit,
    left: limit,
    stacks: 0,
    enemyStacks: 0,
  }
  en.duelHaste = haste
  const unit = api.forUnit(en.aim)
  unit.addBuff({ key: 'duel:speed', stat: 'spdPct', value: params()[3], label: 'Дуэль' })
  setTimer(unit, true)
  refresh(st, ctx, position)
  entry.duel = receipt(api, 'start')
}
export function duelTarget(api, skill) {
  const p = duelPosition(api.state)
  if (p <= 0 || skill.toughness?.focus != null) return skill
  return counterSkill(api, skill, p)
}

export function challengerFactor(st, actor, position) {
  const d = st.shared.duel
  return d && d.hero !== actor && position === duelPosition(st) ? 1 - params()[1] : 1
}
export function defendingDuelist(api, position) {
  const d = api.shared.duel
  return d && d.hero === api.index && position !== duelPosition(api.state) ? 1 - params()[1] : 1
}
export function enemyMorale(st, position, hit, entry) {
  if (!hit || !st.shared.duel || position !== duelPosition(st)) return
  const stacks = st.shared.duel.enemyStacks
  entry.enemyMove.morale = stacks
  hit.strength *= 1 + stacks * params()[4]
}
export function personalMorale(api, entry, skill) {
  const d = api.shared.duel
  if (!d || d.hero !== api.index) return
  const hero = api.member.charId
  const direct = entry.hits.filter(
    (h) =>
      h.charId === hero &&
      !h.additional &&
      !['break', 'superBreak', 'dot', 'additional', 'true'].includes(h.type),
  )
  const pet = api.custom.sprite
  if (pet && direct.some((h) => h.memo)) pet.duelStacks = (pet.duelStacks ?? 0) + 1
  if (skill.slot !== 'memo' && direct.some((h) => !h.memo)) d.stacks++
}
export function duelBonus(st, i, memo, pet) {
  const d = st.shared.duel
  if (!d || d.hero !== i) return 0
  return (memo ? (pet?.duelStacks ?? 0) : d.stacks) * params()[4]
}
function earned(entry, hero, p) {
  let damage = 0
  for (const h of entry.hits ?? []) {
    if (h.charId !== hero) continue
    if (!h.positions) {
      if ((h.position ?? 0) === p) damage += h.dmg
    } else for (const [k, j] of h.positions.entries()) if (j === p) damage += h.portions[k] * h.dmg
  }
  return damage
}
function finish(api, entry, p, en, kind, refresh) {
  const { state: st, ctx } = api
  const unit = api.forUnit(st.shared.duel.hero)
  entry.duel = receipt(api, kind)
  setTimer(unit, false)
  delete st.shared.duel
  if (unit.custom.sprite) delete unit.custom.sprite.duelStacks
  unit.removeBuff('duel:speed')
  if (en) {
    delete en.duelHaste
    delete en.aim
    en.attackTurn = 0
    if (!en.defeat) refresh(st, ctx, p)
  }
  if (kind === 'break' || kind === 'won') {
    unit.addBuff(
      { key: 'duel:honor', stat: 'dmgBonus', value: params()[5], duration: 2, label: 'Честь' },
      'team',
    )
  }
}

// Resolve the progress bar after the attack, including DoTs owned by
// the marked hero. Breaking the bar by any hero also wins the duel.
export function resolveDuel(api, entry, refresh) {
  const { state: st, ctx } = api
  const d = st.shared.duel
  const p = duelPosition(st)
  const en = p < 0 ? null : targetAt(st, p)
  if (!en?.duelHaste || en.defeat)
    return finish(api, entry, p, en?.duelHaste ? en : null, 'defeated', refresh)
  if (entry.enemyMove?.id === 403302004 && entry.position === p)
    return finish(api, entry, p, en, 'lost', refresh)
  const damage = earned(entry, ctx.members[d.hero].charId, p)
  if (damage && d.left != null) d.left = Math.max(0, d.left - damage)
  if (en.broken || (d.left != null && d.left < 1e-7))
    return finish(api, entry, p, en, en.broken ? 'break' : 'won', refresh)
  if (entry.enemyMove?.id === 403302003 && entry.position === p) {
    d.enemyStacks++
    entry.duel = receipt(api, 'strike')
  } else if (damage) entry.duel = receipt(api, 'progress')
}
