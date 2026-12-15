// God-Devourer Offspring, MoC 1037. Monster_W5_Eater_00 at 957e082.
// https://myhsr.wiki/monster/5023020
import { skillInfo } from '../../shared/attacks.js'
import { forcedTarget, draw, weights } from './aggro.js'
import { character, recoverable } from './health.js'
import { fixedLimit } from './hp-limit.js'
import { targetAt, hitPositions } from './targets.js'

const single = 502302001,
  take = 502302002,
  feast = 502302004
const [reserved, ratio, cap, attacks, bonus] = skillInfo(take).params
const [conversion, turns] = skillInfo(502302003).params
const lossKey = 'devour:loss'

// Skill02 disallows servants. The same hero cannot be eaten twice.
// Consult the live state here: Skill01 can draw a counter and remove
// the previous link before the second action of this turn.
function recipient(st, ctx, p) {
  const forced = st.shared.territory ?? forcedTarget(st, ctx, p)
  const line = ctx.members.flatMap(({ charId, idx }) => {
    if (forced != null && forced !== idx) return []
    const pool = st.custom[charId]
    return pool.abducted || pool.hpLimit != null ? [] : [idx]
  })
  if (line.length <= 1) return line[0]
  const values = weights(st, ctx, line)
  const total = values.reduce((a, b) => a + b, 0)
  return draw(
    st,
    line,
    values.map((v) => (total ? v / total : 1 / line.length)),
  )
}

export function devourPlan(st, ctx, p, plan) {
  const en = targetAt(st, p)
  const victim = en.devour ? undefined : recipient(st, ctx, p)
  return [
    plan[0],
    victim == null ? { id: feast, target: 'all', hits: 8 } : { id: take, target: 'prepare', victim },
  ]
}

// AttackAddedRatio is relative to BaseAttack (character plus cone).
// Both the penalty and the converted reward apply only to the hero.
function personal(unit, effect) {
  unit.addBuff(effect)
  unit.unit.buffs.find((b) => b.key === effect.key).masterOnly = true
}

function record(api, p, entry, link, kind, actor = null) {
  const st = api.state
  const { seat, base, initial, left } = link
  const victim = api.forUnit(seat)
  const { max, pool } = character(victim)
  const before = pool.hpRatio ?? 1
  const share = left / attacks
  const limit = 1 - reserved * share
  const stolen = initial * share
  const event = {
    kind,
    position: st.field?.slots[p] ?? p,
    victim: victim.member.charId,
    left,
    limit,
    stolen,
    bonus: bonus * share,
    healed: 0,
    clipped: 0,
  }
  const en = targetAt(st, p)
  const returned = (en.devour?.left ?? left) - left
  if (left) {
    en.devour = { ...link, bonus: event.bonus }
    fixedLimit(pool, limit)
    personal(victim, { key: lossKey, stat: 'atkPct', value: -stolen / base, label: 'Пожирание' })
  } else {
    delete en.devour
    fixedLimit(pool)
    victim.removeBuff(lossKey)
  }
  // BlackBlood limits current and healable HP without an attack. The
  // subsequent HealByTargetMaxHP belongs to the enemy, not a party healer.
  if (kind === 'take') {
    pool.hpRatio = Math.min(before, limit)
    event.clipped = (before - pool.hpRatio) * max
    entry.enemyMove.aim = event.victim
  } else {
    const actual = pool.abducted ? 0 : recoverable(pool, (reserved * returned) / attacks)
    pool.hpRatio = before + actual
    if (actual > 0) delete pool.cocoon
    event.healed = actual * max
  }
  // Attack and kill attribution in this model belongs to the hero. A
  // memosprite's release is thus credited to its master as well.
  if (!left && actor != null) {
    const recipient = api.forUnit(actor)
    const reward = initial * conversion
    event.reward = reward
    event.turns = turns
    event.beneficiary = recipient.member.charId
    // Skill03_Attack is Multiple. Simultaneous releases keep independent
    // magnitudes and durations even when the beneficiary is the same.
    st.shared.devourReward = (st.shared.devourReward ?? 0) + 1
    personal(recipient, {
      key: 'devour:reward:' + st.shared.devourReward,
      stat: 'atk',
      value: reward,
      duration: turns,
      label: 'Жертва искупления',
    })
  }
  ;(entry.devour ??= []).push(event)
}

export function devourAction(api, p, step, entry) {
  if (entry.enemyMove.id === single) entry.enemyMove.hits = 2
  if (step.id !== take || step.victim == null) return
  const seat = step.victim
  const base = api.ctx.members[seat].panel._base.atk
  const initial = Math.min(base * ratio, cap)
  record(api, p, entry, { seat, base, initial, left: attacks }, 'take')
}

function release(api, p, entry, kind, actor) {
  const link = targetAt(api.state, p).devour
  if (!link) return
  const left = kind === 'return' ? link.left - 1 : 0
  record(api, p, entry, { ...link, left }, kind, actor)
}

export function devourHit(api, entry) {
  // Count an attacked target once, regardless of rider packets. A
  // fractional spread is not a confirmed hit on every target.
  const direct = entry.hits.filter((h) => !h.additional && !h.uncertainTarget)
  const positions = hitPositions({ hits: direct }, api.member.charId)
  // OnBeingBreak is a separate trigger. A spread may cause a confirmed
  // break even if its recipient was not sampled for direct-attack counts.
  for (const h of entry.hits) {
    if (h.type === 'break' && h.exo === false && !h.partial && !positions.includes(h.position))
      positions.push(h.position)
  }
  for (const p of positions) {
    const en = targetAt(api.state, p)
    // A lethal blow interrupts the usual return. Deathrattle supplies
    // Skill03 instead, using the actor who actually won kill credit.
    if (!en?.devour || en.defeat) continue
    const kind = en.broken ? 'break' : en.devour.left === 1 ? 'release' : 'return'
    release(api, p, entry, kind, api.index)
  }
}

export function devourDeath(api, p, entry, actor = api.index) {
  release(api, p, entry, 'death', actor)
}
