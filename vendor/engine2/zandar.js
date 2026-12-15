// 11.1.2, Monster_W4_Theoroi_00. Mode changes are turn inserts on a
// single HP bar. Creation (20024) and Infinite Recursion (20028)
// are mutually exclusive events with independent speeds.
import { automatic, skillInfo } from '../../shared/attacks.js'
import { seats } from './recipients.js'
import { arriveFollowers, eliminate } from './elimination.js'
import { loseEnemyHP, hpLost } from './enemy-health.js'
import { roll, uniform } from './random.js'
import { frozenAt } from './equipment.js'
import { extraState, targetAt } from './targets.js'

const creationAV = 7000 / 170
const creationInterval = 10000 / 170
const reloadInterval = 10000 / 210
// 404401013[0] feeds ReloadEffect.AllDamageTypeAddedRatio for Skill16.
const reloadBonus = 0.4
const [potentialBonus, potentialRecovery] = skillInfo(404401002).params
const discussion = (en) => en.zandarSwitches % 2 === 1
const threshold = (en) => (discussion(en) ? 10 : 4)

// Skill02 uses an inverse Creation selector (prefer an unbuffed ally).
// FriendSelect excludes Zandar but does not filter broken allies.
export function realizePotential(st, en, info) {
  const available = en.sides?.filter((t) => !t.defeat)
  if (!available?.length) return
  const fresh = available.filter((t) => !t.potential)
  const pool = fresh.length ? fresh : available
  const picked = st.rng && pool.length > 1 ? Math.floor(uniform(st, 'zandar:creation') * pool.length) : 0
  const ally = pool[picked]
  ally.nextAv = st.av
  ally.potential = potentialBonus
  info.helping = st.field?.slots[ally.position] ?? ally.position
}

// Creation.OnPhase1 heals 50% of the target's own Max HP. An occupied
// part of the bar is unavailable even if the same slot was used before.
export function potentialHeal(ctx, en, position) {
  if (!en.potential || en.defeat) return 0
  const maxHp = ctx.foes[position].cfg.maxHp
  if (!maxHp) return 0
  const missing = hpLost(en) - (en.entryLoss ?? 0) - (en.suppressed ?? 0)
  const amount = Math.min(maxHp * potentialRecovery, Math.max(0, missing))
  if (amount > 0) en.healed = (en.healed ?? 0) + amount
  return amount
}

// Each application marks one previously unmarked ally, even if the
// Entanglement itself is resisted. Aggro and Taunt are not consulted.
function entangleTargets(st, ctx, count) {
  if (!count) return []
  if (st.shared.territory != null) return [st.shared.territory]
  const open = seats(st, ctx)
  if (count >= open.length) return open
  const selected = []
  while (selected.length < count) {
    const i = st.rng ? Math.floor(uniform(st, 'zandar:entangle') * open.length) : 0
    selected.push(open.splice(i, 1)[0])
  }
  return selected
}

// Destruction_Self.OnListenCharacterDie schedules one Skill16 on return
// to Evolution. The attack executes through the common insert queue.
export function insertReversal(st, ctx) {
  const reload = st.enemy.reversal
  if (reload == null) return
  delete st.enemy.reversal
  const id = 404401010
  const [base, , chance, delay, scale, turns] = skillInfo(id).params
  return {
    p: 0,
    step: {
      id,
      reload,
      target: 'all',
      hits: 5,
      split: true,
      scale: base * (1 + reloadBonus * reload),
      effect: { kind: 'entangle', chance, delay, scale, turns },
      effectTargets: entangleTargets(st, ctx, reload),
    },
  }
}

export function wakeZandar(en, now) {
  en.zandarNext = now + creationAV
  en.zandarCount = 0
  en.zandarPairs = 0
  en.zandarSwitches = 0
}
export function zandarInfo(en, switched = false) {
  return {
    mode: discussion(en) ? 'disputation' : 'evolution',
    threshold: threshold(en),
    count: Math.min(threshold(en), en.zandarCount),
    vulnerability: en.zandarSwitches * 0.5,
    ...(en.zandarReload != null && { reload: en.zandarReload }),
    switched,
  }
}
export function creationTime(st) {
  return st.enemy.zandarNext ?? Infinity
}
export function callWarriors(st, ctx) {
  const body = st.enemy
  if (discussion(body)) {
    body.zandarReload++
    body.zandarNext = st.av + reloadInterval
    return { skillName: 'Бесконечная рекурсия', incoming: [], arrivals: [], zandar: zandarInfo(body) }
  }
  const { warrior } = ctx.summons.groups
  const offset = body.sides.length
  const begin = 2 * body.zandarPairs++
  const incoming = warrior.slice(begin, begin + 2).map((slot, i) => ({ position: offset + 1 + i, slot }))
  body.zandarNext = st.av + creationInterval
  body.zandarCount += 2
  return {
    skillName: 'Воины ярости',
    incoming,
    arrivals: arriveFollowers(st, ctx, incoming),
    zandar: zandarInfo(body),
  }
}

// Every dark-team death opens one vacant seat. Allied memosprites also
// move the counter, but never request a replacement in a dark-team seat.
export function lostFollowers(st, positions) {
  const body = st.enemy
  if (!discussion(body)) return
  body.zandarCount += positions.length
  body.zandarVacant = positions
  // Valkyrie01_02.SkillP01: only a surviving Axe may react. The stage
  // permits one Axe, and its AIFlag cannot be queued twice by an AoE.
  if (!positions.length || body.zandarReload == null || body.zandarCount >= threshold(body)) return
  const axe = body.sides.find((s) => s.minion === 'axe')
  if (!axe || axe.vengeance || positions.includes(axe.position) || !canAvenge(st, axe)) return
  axe.vengeance = true
  axe.nextAv = st.av
}

function canAvenge(st, en) {
  return (
    !en.broken &&
    !en.defeat &&
    !frozenAt(st, en.position) &&
    !extraState(st, en.position).skipControlledTurn &&
    !en.debuffs.some((b) => b.key === 'welt:prison')
  )
}

export function vengeance(st, ctx, position) {
  const en = targetAt(st, position)
  delete en.vengeance
  return automatic(ctx.enemyCfg) && canAvenge(st, en)
    ? { id: 403203002, target: 'all', split: true }
    : { id: 403203001 }
}

function tide(slot, position, delay) {
  // DamageStance uses the game's internal scale (ordinary basic = 30).
  return { slot, position, delay, loss: 0.4, gauge: 10 / 3 }
}
function replaceLost(st, ctx) {
  const { blade, axe } = ctx.summons.groups
  const selected = new Set(st.field.slots)
  const incoming = st.enemy.zandarVacant.map((position, i) => {
    const pickAxe = (!st.rng || roll(st, 'zandar:axe', 0.7)) && !selected.has(axe[0])
    const slot = pickAxe ? axe[0] : blade.find((p) => !selected.has(p))
    selected.add(slot)
    return tide(slot, position, i % 2 === 0 ? 0.5 : 1.5)
  })
  delete st.enemy.zandarVacant
  return {
    skillName: 'Создания чёрного течения',
    incoming,
    arrivals: arriveFollowers(st, ctx, incoming),
    zandar: zandarInfo(st.enemy),
  }
}
export function changeMode(st, ctx) {
  const body = st.enemy
  if (body.zandarSwitches == null) return
  if (body.zandarCount < threshold(body)) return body.zandarVacant ? replaceLost(st, ctx) : undefined
  const leaving = st.field.slots.slice(1)
  if (leaving.length)
    eliminate(
      st,
      ctx,
      body.sides.map((e) => e.position),
    )
  delete body.zandarVacant
  body.zandarStorm = false
  body.zandarSwitches++
  body.attackTurn = 0
  body.zandarCount = 0
  body.zandarPairs = 0
  delete st.shared.skipControlledTurn
  delete st.shared.skipFrozenTurn
  delete st.shared.breakControl
  // Skill05 and Skill16 both dispel STAT_CTRL before recovering a break.
  for (const c of Object.values(st.custom)) {
    if (Array.isArray(c.frozen)) c.frozen[0] = 0
    if (c.freeze) c.freeze = false
  }
  body.debuffs = body.debuffs.filter(
    (b) => b.key !== 'welt:prison' && b.key !== 'break:prison' && !(body.broken && b.untilRecovery),
  )
  if (body.broken) {
    body.broken = false
    body.toughness = ctx.foes[0].total
    if (st.shared.exoMax) st.shared.exo = 0
    for (const t of body.triggers) t.used = false
  }
  if (!discussion(body)) {
    if (automatic(ctx.enemyCfg)) body.reversal = body.zandarReload ?? 0
    delete body.zandarReload
    body.zandarNext = st.av + creationAV
    return {
      skillName: 'Режим эволюции',
      zandar: zandarInfo(body, true),
      incoming: [],
      arrivals: [],
      leaving,
    }
  }
  if (automatic(ctx.enemyCfg)) {
    body.zandarReload = 0
    body.zandarNext = st.av + 0.5 * reloadInterval
  } else delete body.zandarNext
  body.nextAv = st.av
  const { blade, axe } = ctx.summons.groups
  // [far left, left, main, right, far right] = [3,1,0,2,4].
  const incoming = [tide(blade[0], 1, 0), tide(blade[1], 3, 0.5), tide(axe[0], 2, 1), tide(blade[2], 4, 1.5)]
  return {
    skillName: 'Режим обсуждения',
    zandar: zandarInfo(body, true),
    incoming,
    arrivals: arriveFollowers(st, ctx, incoming),
    leaving,
  }
}

// Skill12 / Destruction.OnAfterSkillUse, MCommon_FastAction_Permanent.
export function tideTurn(st, ctx, en, position, acted) {
  const extra = !!en.fastTurn
  delete en.fastTurn
  if (!acted || en.defeat) return
  const paid = loseEnemyHP(st, ctx, position, 0.2)
  if (!extra && !en.broken) {
    en.fastTurn = true
    en.nextAv = st.av
  }
  const hpLeft = Math.max(1, ctx.foes[position].cfg.maxHp - hpLost(en))
  return { extra, paid: Math.round(paid * 10) / 10, hpLeft: Math.round(hpLeft * 10) / 10 }
}
