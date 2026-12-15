// Harbinger of Death: Swarm Nightmare, stage 30127121, monster 3024030.
// Unlike 3024020, this boss shares neither Sam's burn nor his SP mechanic.
import { delay, openExo } from './targets.js'
import { hpLost } from './enemy-health.js'
import { arriveFollowers } from './elimination.js'
import { summonTimer } from './overrides/1313_sunday.js'

const mark = 'swarm:nemesis'
export function shouldReplicate(st, ctx) {
  return (
    ctx.summons?.kind === 'swarm' &&
    st.field.slots[0] === ctx.summons.body &&
    !st.enemy.replication &&
    !st.enemy.broken
  )
}
function selectHero(st, ctx) {
  const seat = ctx.enemyCfg.nemesis - 1
  const active = (i) => st.units[i]?.nextAv < 1e12
  const chosen = [seat, ctx.mainC, ...st.units.map((_, i) => i)].find(active)
  return chosen ?? ctx.mainC
}
function advanceSummon(st, m) {
  const id = summonTimer(m) ?? { 1222: 'fuyuan', 1512: 'summer:songbirds' }[m.charId]
  for (const t of st.timers) {
    const dragon = t.id === 'dan:souldragon' && st.custom['1414']?.bondmate === m.idx
    if ((t.id === id || dragon) && t.nextAv < 1e12) t.nextAv = st.av
  }
}
export function replicate(st, ctx) {
  const body = st.enemy
  body.replication = true
  body.nextPair = 3
  body.nemesis = selectHero(st, ctx)
  body.charges = 1
  const unit = st.units[body.nemesis]
  if (unit.nextAv < 1e12) unit.nextAv = st.av
  unit.buffs.push({ key: mark, stat: 'breakEffect', value: 2, stacks: 1, label: 'Заклятый враг' })
  advanceSummon(st, ctx.members[body.nemesis])
  const incoming = ctx.summons.groups.sting.map((slot, j) => ({
    slot,
    position: j + 1,
    delay: 0.75 + 0.25 * j,
  }))
  return { skillName: 'Репликация генов', incoming, arrivals: arriveFollowers(st, ctx, incoming) }
}
export function swarmInfo(st, ctx) {
  const body = st.enemy
  return {
    spd: body.spdCur,
    selected: ctx.members[body.nemesis]?.charId,
    charges: body.charges,
    corrosion: body.corrosion ?? 0,
    enhanced: body.replication,
    open: !!body.swarmWindow,
  }
}

export function swarmHit(body, id) {
  const n = body.sides.filter((e) => e.minion === 'sting' && !e.defeat).length
  const hit = { target: 'aggro', exclude: body.nemesis }
  switch (id) {
    case 1:
      return { ...hit, scale: 2.4 + 0.3 * n }
    case 2:
      return { ...hit, target: 'blast', scale: 2.4 + 0.3 * n, adjacent: 1.8 + 0.3 * n }
    case 3:
      return { ...hit, scale: 3 + 0.4 * n }
    case 5:
      return { target: 'all', scale: 3 + 0.5 * n }
  }
}

// Skill03 + Skill06 alternate with Skill01 + Skill02. Skill05 interrupts
// the sequence when the surviving stings have built up all five charges.
export function swarmTurn(st, ctx, refresh) {
  const body = st.enemy
  let skill, healed
  if (body.charges >= 5) {
    skill = 5
    const hp = ctx.foes[0].cfg.maxHp
    healed = Math.max(0, Math.min(0.1 * hp, body.corrosion ?? 0, hpLost(body) - (body.debt ?? 0)))
    body.healed = (body.healed ?? 0) + healed
    body.corrosion = Math.max(0, (body.corrosion ?? 0) - healed)
    body.nextPair = 1
    body.charges = 0
  } else if (body.nextPair === 3) {
    skill = 6
    body.nextPair = 1
    for (const side of body.sides) {
      side.bugHaste = 2
      refresh(st, ctx, side.position)
    }
  } else {
    skill = 2
    body.nextPair = 3
  }
  return { ...swarmInfo(st, ctx), skill, healed }
}
export function stingAction(st, ctx, en, refresh) {
  const body = st.enemy
  if (en.bugHaste && --en.bugHaste === 0) refresh(st, ctx, en.position)
  body.charges = Math.min(5, body.charges + 1)
  if (body.charges === 5) body.nextAv = st.av
  return swarmInfo(st, ctx)
}
export function dropReplication(st, ctx, refresh) {
  const body = st.enemy
  const selected = ctx.members[body.nemesis].charId
  const unit = st.units[body.nemesis]
  unit.buffs = unit.buffs.filter((b) => b.key !== mark)
  body.replication = false
  body.swarmWindow = true
  body.charges = 0
  body.corrosion = 0
  delete body.nemesis
  refresh(st, ctx, 0)
  if (!body.broken) {
    body.toughness = 0
    body.broken = true
    body.breaks++
    openExo(st, ctx)
    delay(body, 0.25)
  }
  delay(body, 2)
  return { ...swarmInfo(st, ctx), selected, skill: 7 }
}

// 802201204, Monster_SW_Minion01_00, Skill04. ByMaxHP uses the
// caster's HP (see NOTICE for the source and the uncertainty). The hit
// precedes the incoming damage modifier, including in a chain reaction.
// OnBeingBreak resets AIFlag while the surviving stings keep Enhance.
// The five-charge Skill05 still takes precedence over this pair on recovery.
export function breakReplication(body) {
  if (body.replication) body.nextPair = 3
}
