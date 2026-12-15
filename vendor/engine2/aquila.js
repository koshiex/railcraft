// 402301005 / 402302005 and 402301006 / 402302006, MonsterSkillConfig.
// Monster_W4_Griffin_00 and Monster_W4_Unicorn_00, Debuff_Mark.OnStack.
// https://honkai-star-rail.fandom.com/wiki/Noontide_Gryphon#Skills
import { draw } from './aggro.js'
import { inflict } from './enemy-effects.js'
import { applyLoss, damagePlan } from './incoming.js'
import { identityOf, recipient, seats, statusOf } from './recipients.js'

const aquila = 'aquila'
const oronyx = 'oronyx'
const markedBy = {
  402301002: aquila,
  402301004: aquila,
  402302002: oronyx,
  402302004: oronyx,
}

// An enemy's position can change when a neighbour is defeated. Retain the
// source's original slot, including zero, until its marks are resolved.
const sourceSlot = (st, position) => st.field?.slots[position] ?? position

function pick(st, pool) {
  if (pool.length < 2) return pool[0]
  return draw(
    st,
    pool,
    pool.map(() => 1 / pool.length),
    true,
  )
}

// Skill03 checks for its own mark and only then fills missing places.
// Taunt is checked by Skill04 when the charged attack actually fires.
export function markAim(st, ctx, position, id) {
  if (id !== 402301003 && id !== 402302003) return
  if (st.shared.territory != null) return [st.shared.territory]
  const kind = id === 402301003 ? aquila : oronyx
  const limit = kind === aquila ? 1 : 2
  const open = seats(st, ctx)
  const targets = []
  while (open.length && targets.length < limit) {
    const priority = open.filter((seat) => statusOf(st, ctx, seat)[kind] != null)
    const seat = pick(st, priority.length ? priority : open)
    targets.push(seat)
    open.splice(open.indexOf(seat), 1)
  }
  return targets
}

export function clearOronyx(st, ctx, i) {
  const hero = statusOf(st, ctx, i)
  if (hero.oronyx == null) return false
  delete hero.oronyx
  return true
}

export function clearAquila(st, ctx, actor, position) {
  const pool = []
  const source = sourceSlot(st, position)
  for (const { idx, charId } of ctx.members) {
    const hero = st.custom[charId]
    if (hero.aquila === source) delete hero.aquila
    if (hero.oronyx === source) delete hero.oronyx
    if (hero.aquila != null && !hero.abducted) pool.push(idx)
  }
  if (!pool.length || !ctx.members[actor]) return
  const seat = pool.includes(actor) ? actor : pick(st, pool)
  delete statusOf(st, ctx, seat).aquila
  return seat
}

export function resetMarks(st) {
  for (const hero of Object.values(st.custom)) {
    delete hero.aquila
    delete hero.oronyx
  }
}

// Entanglement increases once per subsequent attack, not per animation hit.
// The inflicting action must call this before applying the new control.
export function amplifyEntangle(api) {
  const entangle = api.custom.threats?.entangle
  if (entangle) entangle.stacks = Math.min(5, entangle.stacks + 1)
}

function drain(api, special) {
  if (special) return 0
  const taken = Math.min(api.unit.energy, 40)
  if (taken > 0) {
    api.setEnergy(api.unit.energy - taken)
    const total = api.unit.custom.enemyEnergy
    if (total) total.drained = (total.drained ?? 0) + taken
  }
  return taken
}

function damage(api, hit, mark) {
  const extra = mark.kind === 'mixed' ? { maxHpRatio: 0.25, trueDamage: true } : { scale: 1.5 }
  const packets = damagePlan(api, [api.index], {
    position: hit.position,
    strength: hit.strength,
    energy: 0,
    ...extra,
  })
  for (const packet of packets) {
    const target = recipient(api, packet.index)
    const hpBefore = target.custom.hpRatio ?? 1
    applyLoss(target, packet)
    const loss = { hpBefore, hpAfter: target.custom.hpRatio ?? 1, damage: packet.damage }
    if (packet.indirect) (mark.transfers ??= []).push({ ...identityOf(target), ...loss })
    else Object.assign(mark, loss)
  }
}

export function applyMark(api, hit, special) {
  const kind = markedBy[hit.id]
  // Neither Debuff_Mark has CanBeAddedToServant or a chance check.
  if (!kind || api.master) return
  const { custom, state } = api
  const source = sourceSlot(state, hit.position ?? 0)
  if (custom.aquila == null && custom.oronyx == null) {
    custom[kind] = source
    return { kind, source, triggered: false }
  }
  const mark = { kind: custom[kind] != null ? kind : 'mixed', source, triggered: true }
  delete custom.aquila
  delete custom.oronyx
  // The direct hit's energy (and overflow) has already been counted.
  // Aquila subtracts before its Fire packet. A mixed pair does it after
  // the True DMG packet. Only the subsequent Entanglement can be resisted.
  if (mark.kind === aquila) mark.drained = drain(api, special)
  damage(api, hit, mark)
  if (mark.kind === 'mixed') mark.drained = drain(api, special)
  if (mark.kind !== aquila) {
    const effect = { kind: 'entangle', chance: 1.2, delay: 0.4, turns: 1, scale: 1, stacks: 1, max: 5 }
    mark.effects = inflict(api, { ...hit, effect }, true)
  }
  return mark
}
