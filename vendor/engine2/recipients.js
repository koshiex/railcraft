// The hero slot stays fixed when a spirit joins or leaves the formation.
// Offsets are internal. Only the game unit IDs are sent to the report.
// https://hsr.keqingmains.com/misc/memosprite-mechanics/
import { spirits } from '../../shared/spirits.js'
import { spriteEffects } from './sprite-buffs.js'
import { party } from './health.js'

export const isSpirit = (seat) => seat >= 4
export const ownerOf = (seat) => seat % 4
export const spiritOf = (hero) => hero + 4
export function seats(st, ctx) {
  const line = []
  const active = ctx.enemyCfg?.attacks === 'auto' && !ctx.enemyCfg.incoming
  for (let i = 0; i < ctx.members.length; i++) {
    if (!st.custom[ctx.members[i].charId]?.abducted) line.push(i)
    if (!active) continue
    const id = ctx.members[i].charId
    const pet = st.custom[id]?.sprite
    if (pet && pet.hpRatio > 0 && spirits[id]?.kind === pet.kind) line.push(spiritOf(i))
  }
  return line
}

export function idOf(ctx, seat) {
  const hero = ctx.members[ownerOf(seat)].charId
  return isSpirit(seat) ? spirits[hero].id : hero
}
export function statusOf(st, ctx, seat) {
  const hero = st.custom[ctx.members[ownerOf(seat)].charId]
  return isSpirit(seat) ? hero.sprite : hero
}
export function buffsOf(st, ctx, seat) {
  return isSpirit(seat) ? spriteEffects(st, ctx, ownerOf(seat)) : st.units[seat].buffs
}

const timers = { garmentmaker: 'aglaea:garmentmaker', evey: 'evernight:evey', songbirds: 'summer:songbirds' }
export function petTimer(pet, i) {
  return pet.kind === 'mem' ? 'mem:' + i : timers[pet.kind]
}

// An attack can affect this independent pool, shield and action clock,
// while sharing only the gauge with the master.
export function recipient(api, seat) {
  if (!isSpirit(seat)) return api.forUnit(seat)
  const i = ownerOf(seat)
  const master = api.forUnit(i)
  const { ctx, state } = master
  const id = idOf(ctx, seat)
  const pet = master.custom.sprite
  const target = party(master).find((t) => t.i === i && t.kind)
  const timer = state.timers.find((t) => t.id === petTimer(pet, i))
  const unit = {
    custom: master.unit.custom,
    get buffs() {
      return spriteEffects(state, ctx, i)
    },
    get turns() {
      return timer?.turns ?? 0
    },
    get spdCur() {
      return timer?.spd ?? 1
    },
    get nextAv() {
      return timer?.nextAv ?? Infinity
    },
    set nextAv(n) {
      if (timer) timer.nextAv = n
    },
    get energy() {
      return master.unit.energy
    },
  }
  return {
    ...master,
    master,
    target,
    seat,
    unit,
    timer,
    custom: pet,
    member: { charId: id, name: spirits[master.member.charId].name, member: {} },
    stats: (j) => (j == null || j === seat ? { ...master.stats(i, true), hp: target.max } : master.stats(j)),
    getBuff: (key, j) => (j != null ? master.getBuff(key, j) : unit.buffs.find((b) => b.key === key)),
    removeBuff(key) {
      pet.buffs = pet.buffs?.filter((b) => b.key !== key)
    },
    addBuff(effect) {
      const list = (pet.buffs ??= [])
      const next = { ...effect, stacks: 1, src: i, appliedIn: -1, remaining: effect.duration ?? null }
      const old = list.find((b) => b.key === effect.key)
      if (old) Object.assign(old, next)
      else list.push(next)
    },
  }
}

export function identityOf(api) {
  return { charId: api.member.charId, ...(api.master && { owner: api.master.member.charId }) }
}
