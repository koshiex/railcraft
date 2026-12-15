// https://hsr.keqingmains.com/fu-xuan/
// https://www.prydwen.gg/star-rail/guides/damage-formula/
import { gryphonDamage } from './corrosion.js'
import { defendingDuelist } from './duel.js'
import { recipientDebuffs } from './equipment.js'
import { drainSprite, consumeHp } from './health.js'
import { recipient, statusOf } from './recipients.js'
import { blockWithStatue } from './statues.js'
import { absorb } from './barriers.js'
import { pickParams } from './effects.js'

function cone(ctx, m, id) {
  const lc = m.member.lightcone
  if (lc?.id === id) return pickParams(ctx.data.lightcones[id].params, lc.superimposition)
}

function safeguards(api) {
  const { ctx } = api
  const fu = ctx.members.find(
    (m) => m.charId === '1208' && (api.shared.territory == null || api.shared.territory === m.idx),
  )
  const split = fu && api.getBuff('fu:hp', fu.idx) ? fu.skills.skill.params[0] : 0
  let res = 0,
    wildfire = 0
  for (const m of ctx.members) {
    const day = cone(ctx, m, '21002')
    if (day) res = Math.max(res, day[1])
    const wild = cone(ctx, m, '21023')
    if (wild) wildfire = Math.max(wildfire, wild[1])
  }
  const pearl = ctx.members.find((m) => m.charId === '1503' && api.shared.territory == null)
  return { fu, split, res, wildfire, pearl }
}
function mitigation(api, team, dot, position) {
  const { ctx, member, unit, custom } = api
  let factor = api.shared.duel ? defendingDuelist(api, position) : 1
  const reduce = (value) => {
    factor *= 1 - value
  }
  if (api.shared.territory != null && api.shared.soulscorch) reduce(0.75)
  if (team.fu) reduce(team.fu.skills.talent.params[0])
  if (team.wildfire && unit.turns - Number(unit.inTurn) < 5) reduce(team.wildfire)
  if (member.guard) reduce(member.guard)
  const landau = cone(ctx, member, '21009')
  if (landau) reduce(landau[1])
  const texture = cone(ctx, member, '24002')
  if (texture && unit.buffs.some((b) => b.stat === 'shield' || b.key === 'avent:wager')) reduce(texture[4])
  for (const b of unit.buffs) {
    if (b.stat === 'dmgReduction') reduce(b.value * b.stacks)
    if (b.key === 'bailu:invigorate') reduce(0.1)
  }
  const hp = custom.hpRatio ?? 1
  if (team.pearl) {
    const p = team.pearl.skills.talent.params
    if (hp <= p[0]) reduce(p[3])
  }
  switch (member.charId) {
    case '1107':
      if (!dot) reduce(member.skills.talent.params[2])
      break
    case '1221':
      if (custom.parry) reduce(0.2)
      break
    case '1310': {
      const [max, , threshold] = member.skills.talent.params
      reduce(max * (custom.burn ? 1 : Math.min(1, (1 - hp) / (1 - threshold))))
      break
    }
    case '1315':
      if (!dot && recipientDebuffs(api.state, position).some((b) => b.key === 'boothill:duel'))
        factor *= 1 + member.skills.skill.params[1] - (api.eidolon >= 4 ? 0.12 : 0)
      break
    case '1507':
      if (custom.fury) reduce(0.5)
      break
  }
  return factor
}

export function attackerMultiplier(api, position = 0) {
  let atkDown = 0,
    weaken = 0
  for (const b of recipientDebuffs(api.state, position)) {
    if (b.stat === 'atkReduction') atkDown += b.stacks * b.value
    if (b.stat === 'weaken') weaken += b.stacks * b.value
  }
  return Math.max(0, 1 - atkDown) * Math.max(0, 1 - weaken)
}

// Redistribution precedes the individual DEF, RES and mitigation passes.
// Gather all transfers in one packet per recipient. Transferring part of
// an attack doesn't turn Fu Xuan into one of the direct targets.
function redirect(packets, team) {
  if (!team.split) return
  const to = team.fu.idx
  let sum = 0
  for (const packet of packets) {
    if (packet.index === to) continue
    const diverted = packet.raw * team.split
    packet.diverted = diverted
    packet.raw -= diverted
    sum += diverted
  }
  if (!sum) return
  const direct = packets.find((t) => t.index === to)
  if (direct) {
    direct.raw += sum
    direct.transferred = sum
  } else packets.push({ index: to, raw: sum, transferred: sum, indirect: true, energy: 0 })
}

// Resolve recipients against one snapshot before any HP-loss reaction.
export function damagePlan(api, targets, hit, counts) {
  const { ctx, shared } = api
  if (hit.scale == null && hit.rawDamage == null && hit.maxHpRatio == null && hit.hpScale == null) {
    const solo = shared.territory != null && shared.soulscorch ? 0.25 : 1
    return targets.map((index, n) => {
      const part = (n && hit.adjacent) || hit
      return { index, ratio: part.hpLoss * solo, energy: part.energy }
    })
  }
  const team = safeguards(api)
  const packets = targets.map((index, n) => {
    if (hit.hpScale != null)
      return { index, raw: recipient(api, index).stats().hp * hit.hpScale, energy: hit.energy }
    if (hit.maxHpRatio != null)
      return { index, raw: recipient(api, index).stats().hp * hit.maxHpRatio, energy: hit.energy }
    if (hit.scale != null) {
      const scale = (n && hit.adjacent) || hit.scale
      // One snapshot and one HP-loss/counter callback per target. Bounces
      // contribute their own raw damage and energy before the cap.
      const count = counts?.[n] ?? 1
      const energy = n && hit.adjacentEnergy != null ? hit.adjacentEnergy : hit.energy
      const kind = hit.bonus?.kind
      const status = kind && statusOf(api.state, ctx, index)
      const extra =
        status &&
        (status.threats?.[kind] ||
          (kind === 'burn' && status.samBurn) ||
          (kind === 'fear' && status.threats?.fearPre))
          ? hit.bonus
          : null
      const raw = (hit.strength ?? ctx.enemyCfg.scriptAttack) * (scale * count + (extra?.scale ?? 0))
      const corrosion = hit.id === 403303004 ? gryphonDamage(recipient(api, index)) : 0
      return {
        index,
        raw: raw + corrosion,
        ...(corrosion ? { corrosion } : {}),
        count,
        energy: energy * count + (extra?.energy ?? 0),
        ...(extra && { bonus: kind }),
      }
    }
    const part = (n && hit.adjacent) || hit
    return { index, raw: part.rawDamage, energy: part.energy }
  })
  redirect(packets, team)
  const level = 200 + 10 * (hit.dot ? hit.level : ctx.foes[hit.position ?? 0].level)
  const source = hit.dot || hit.maxHpRatio != null ? 1 : attackerMultiplier(api, hit.position)
  for (const packet of packets) {
    const { raw, index, diverted, transferred } = packet
    const target = recipient(api, index)
    const stats = target.stats()
    const defense = hit.trueDamage || hit.maxHpRatio != null ? 1 : level / (level + Math.max(stats.def, 0))
    const fear = !!target.custom.hearseSign
    const factor =
      source * (1 - team.res) * mitigation(target, team, !!hit.dot, hit.position) * (fear ? 1.1 : 1)
    // Alien Dream is consumed once by a direct attack, including one
    // that the shield absorbs. A DOT or a transfer does not wake it.
    const dream = !hit.dot && !hit.trueDamage && !packet.indirect && target.custom.threats?.sleep
    if (dream) packet.woke = true
    const arlanGuard = !!target.custom.arlanGuard && !hit.trueDamage && !hit.dot && !packet.indirect
    const statue =
      !!target.custom.statueBarrier &&
      !hit.dot &&
      !packet.indirect &&
      blockWithStatue(target.custom, hit, index)
    const mitigationFactor = statue
      ? 0
      : hit.trueDamage
        ? 1
        : arlanGuard
          ? 0
          : factor * (dream ? 1 + (dream.amount ?? 0.5) : 1)
    const taken = raw * defense * mitigationFactor
    packet.maxHp = stats.hp
    packet.damage = {
      raw,
      defense,
      mitigation: mitigationFactor,
      ...(arlanGuard && { ward: true }),
      ...(statue && { statue: true }),
      ...(fear && { fear }),
      taken,
      ...(diverted ? { diverted } : {}),
      ...(transferred ? { transferred } : {}),
    }
    packet.ratio = taken / stats.hp
  }
  for (const packet of packets) absorb(recipient(api, packet.index), packet)
  if (team.pearl) block(api.forUnit(team.pearl.idx), packets)
  return packets
}

// https://www.prydwen.gg/star-rail/characters/pearl/
// Shields spend their HP first in this model. The shared resource is then
// consumed in target order, stopping exactly when the reserve runs out.
function block(pearl, packets) {
  const [, ratio, , , price] = pearl.skillOf('talent').params
  for (const packet of packets) {
    if (!(pearl.custom.gr > 0)) break
    const d = packet.damage
    const amount = Math.min(pearl.custom.gr * price, d.taken * ratio)
    if (!amount) continue
    d.blocked = amount
    d.taken -= amount
    packet.ratio = d.taken / recipient(pearl, packet.index).stats().hp
    pearl.custom.gr = Math.max(0, pearl.custom.gr - amount / price)
    if (pearl.custom.gr < 1e-9) {
      pearl.custom.gr = 0
      pearl.removeBuff('pearl:res', 'team')
    }
  }
}

export function applyLoss(api, packet, attacked = false) {
  const before = api.custom.hpRatio ?? 1
  if (packet.damage) recordDamage(api, packet, before)
  if (api.master) drainSprite(api.master, api.target, packet.ratio, packet.directId, packet.directPhase)
  else consumeHp(api, api.index, packet.ratio, attacked, packet)
  if (attacked && api.custom.arlanGuard) delete api.custom.arlanGuard
}

export function dismissIfDefeated(api) {
  if (api.master && api.custom.hpRatio <= 0 && api.custom === api.master.custom.sprite)
    api.master.member.hooks.onSpriteDefeated?.(api.master)
}

// Mark potential killing blows. The whole action must resolve before
// knockdown.js can allocate saves and register an unprevented defeat.
export function recordDamage(api, packet, before) {
  const { damage, ratio } = packet
  const key = api.master ? 'spriteReceived' : 'received'
  const totals = (api.unit.custom[key] ??= { raw: 0, taken: 0, absorbed: 0, blocked: 0 })
  totals.raw += damage.raw
  totals.taken += damage.taken
  totals.absorbed += damage.absorbed ?? 0
  totals.blocked += damage.blocked ?? 0
  if (ratio >= before - 1e-12 && ratio > 0) {
    damage.lethal = true
    if (api.master) totals.defeats = (totals.defeats ?? 0) + 1
  }
}
