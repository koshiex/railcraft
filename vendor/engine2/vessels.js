// Flame Reaver of the Deepest Dark, MoC 1037. Monster_W4_FireProwler_00
// and _01 at 957e082. PassiveSkill01 occurs twice on a vessel. The regular
// summon uses 403202004[1], as verified by the Pain of Parting description.
// https://honkai-star-rail.fandom.com/wiki/Flame_Reaver_of_the_Deepest_Dark
import { skillInfo } from '../../shared/attacks.js'
import { arriveFollowers } from './elimination.js'
import { markDepartures } from './escort-ledger.js'
import { hpLost, loseEnemyHP } from './enemy-health.js'
import { targetAt } from './targets.js'

const blast = 403202001,
  area = 403202002,
  charged = 403202003
const storm = 403401001,
  fate = 403401002,
  roads = 403401003
const assist = 403401004,
  charge = 403401005,
  suffering = 403401006,
  release = 403401007
const [, , , layers, deathRatio] = skillInfo(storm).params
const [gain, regularRatio] = skillInfo(403202004).params
const [chargeGain, chargeRatio, delay] = skillInfo(charge).params
const isVessel = (id) => id === blast || id === area || id === charged

function living(st, ctx, p, id) {
  const owner = st.field.slots[p]
  return ctx.foes.flatMap(({ cfg }, q) =>
    cfg.escortOf === owner &&
    (id == null ? isVessel(cfg.attackId) : cfg.attackId === id) &&
    !targetAt(st, q).defeat
      ? [q]
      : [],
  )
}

// All members of a batch use a single CurrentHPRatio snapshot. Save the
// actual payment by stable slot. A later replacement has a different cost.
function pay(st, ctx, p, slot, ratio) {
  const en = targetAt(st, p)
  const amount = loseEnemyHP(st, ctx, p, ratio)
  en.vesselCosts = { ...en.vesselCosts, [slot]: amount }
  return amount
}
function hpRatio(st, ctx, p) {
  return Math.max(0, 1 - hpLost(targetAt(st, p)) / ctx.foes[p].cfg.maxHp)
}

function absorb(st, ctx, p, id) {
  const en = targetAt(st, p)
  const positions = living(st, ctx, p, id)
  let healed = 0
  for (const q of positions) {
    targetAt(st, q).absorbed = true
    healed += en.vesselCosts?.[st.field.slots[q]] ?? 0
  }
  healed = Math.min(healed, Math.max(0, hpLost(en) - (en.entryLoss ?? 0) - (en.suppressed ?? 0)))
  if (healed) en.healed = (en.healed ?? 0) + healed
  return { count: positions.length, healed }
}

function summon(st, ctx, p, id) {
  const en = targetAt(st, p)
  const hot = id === charge
  const n = Math.min(en.phase === 2 ? 4 : 2, 5 - ctx.enemyCount)
  if (hot) {
    en.vesselPower = (en.vesselPower ?? 0) + chargeGain
    en.vesselCharging = true
  }
  const vessels = { kind: hot ? 'charge' : 'summon', count: n, power: en.vesselPower ?? 0, paid: 0 }
  const step = { id, summon: 'vessels', vessels }
  if (hot) return { ...step, target: 'prepare', charge: true, delay }
  return { ...step, target: id === storm ? 'blast' : 'all' }
}

export function vesselSpawn(st, ctx, p, step, empty) {
  const id = step.id === storm ? blast : step.id === fate ? area : charged
  const slots = empty.filter((s) => ctx.allFoes[s].cfg.attackId === id).slice(0, step.vessels.count)
  const ratio = hpRatio(st, ctx, p) * (id === charged ? chargeRatio : regularRatio)
  step.vessels.count = slots.length
  return slots.map((slot, i) => {
    step.vessels.paid += pay(st, ctx, p, slot, ratio)
    return { slot, position: ctx.enemyCount + i, delay: 1 }
  })
}

// The assist uses the same targets as the original cast. Each living
// vessel contributes an extra packet with SPHitRatio=0.5 of the boss's 10.
function synergy(st, ctx, p, step) {
  const en = targetAt(st, p)
  const single = step.target === 'blast'
  const id = single ? blast : area
  const { count, healed } = absorb(st, ctx, p, id)
  en.vesselPower = (en.vesselPower ?? 0) + gain * count
  const [base, side] = skillInfo(single ? storm : fate).params
  const add = skillInfo(id)
  return {
    ...step,
    scale: base + count * add.params[0],
    ...(single ? { adjacent: side + count * add.params[1] } : {}),
    energy: skillInfo(assist).energy + count * add.energy,
    hits: 1 + count,
    vessels: { kind: 'assist', count, power: en.vesselPower, healed },
  }
}

function finisher(st, ctx, p, id) {
  const en = targetAt(st, p)
  const power = en.vesselPower ?? 0
  delete en.vesselPower
  delete en.vesselCharging
  const [times, extra, base] = skillInfo(id).params
  const packets = power * times
  const vessels = { kind: 'release', count: 0, power }
  if (id === release) Object.assign(vessels, absorb(st, ctx, p, charged))
  // Skill05 encodes the middle two of eight points in a single double hit.
  const hits = 1 + packets - Number(id === suffering && packets === 8)
  return { id, target: 'all', scale: base + packets * extra, hits, vessels }
}

export function vesselStep(st, ctx, p, step) {
  if (!ctx.escorts?.[st.field?.slots[p]]) return step
  const en = targetAt(st, p)
  const id = typeof step === 'number' ? step : step.id
  if (id === storm || id === fate || id === charge) return summon(st, ctx, p, id)
  // AIFlag 3 repeats the opening pair if all four are already dead.
  // Once Roads Mingled has started, each empty assist still attacks.
  if (id === roads && en.phase !== 2) {
    delete en.vesselRepeat
    if (!living(st, ctx, p).length) {
      en.attackTurn = 1
      en.vesselRepeat = true
      return summon(st, ctx, p, storm)
    }
  }
  if (id === assist && en.vesselRepeat) {
    delete en.vesselRepeat
    return summon(st, ctx, p, fate)
  }
  if (id === assist) return synergy(st, ctx, p, step)
  if (id === suffering || id === release) return finisher(st, ctx, p, id)
  return step
}

// Separate mortality from dismissal. The latter neither damages the boss
// nor rewards a kill. In a simultaneous hit, naturally defeated units
// still go through the ordinary defeat ledger.
function dismiss(st, ctx, p) {
  const en = targetAt(st, p)
  delete en.vesselPower
  delete en.vesselCosts
  delete en.vesselCharging
  delete en.vesselRepeat
  if (!st.field) return
  markDepartures(st, living(st, ctx, p))
}

export function clearVessels(st, ctx, p) {
  delete targetAt(st, p).vesselKills
  dismiss(st, ctx, p)
}
export function breakVessels(st, ctx, p) {
  if (targetAt(st, p).vesselCharging) dismiss(st, ctx, p)
}

// _00 DeathRattle (11948–12130) and HPBack (12230–12899). The latter
// records indices before deaths and spends up to one charge per vessel.
// The queue is consumed by restoreVessels after removal of the old bodies.
export function vesselLoss(st, ctx) {
  const ratios = new Map()
  for (const q of st.shared.defeated ?? []) {
    const { attackId: id, escortOf: owner } = ctx.foes[q].cfg
    if (!isVessel(id) || owner == null) continue
    const p = st.field.slots.indexOf(owner)
    if (p < 0 || targetAt(st, p).defeat) continue
    const en = targetAt(st, p)
    en.vesselKills = Math.min(layers, (en.vesselKills ?? 0) + 1)
    let amount = 0,
      restored = false
    if (id !== charged) amount = loseEnemyHP(st, ctx, p, deathRatio, 'vessel')
    else if (en.vesselCharging && en.vesselPower > 0 && !en.broken) {
      if (!ratios.has(p)) ratios.set(p, hpRatio(st, ctx, p) * chargeRatio)
      const slot = st.field.slots[q]
      amount = pay(st, ctx, p, slot, ratios.get(p))
      en.vesselPower--
      restored = true
      ;(st.shared.restoreVessels ??= []).push({ slot, position: q, delay: 1 })
    }
    targetAt(st, q).defeat.vesselLoss = {
      owner,
      amount,
      power: en.vesselPower ?? 0,
      layers: layers - en.vesselKills,
      restored,
    }
  }
}

export function restoreVessels(st, ctx) {
  const queue = st.shared.restoreVessels
  if (!queue) return
  delete st.shared.restoreVessels
  const incoming = queue
    .filter(({ slot }) => {
      const p = st.field.slots.indexOf(ctx.allFoes[slot].cfg.escortOf)
      return p >= 0 && targetAt(st, p).vesselCharging
    })
    .sort((a, b) => a.position - b.position)
  if (!incoming.length) return
  for (const [i, row] of incoming.entries()) row.position = Math.min(row.position, ctx.enemyCount + i)
  const position = st.field.slots.indexOf(ctx.allFoes[incoming[0].slot].cfg.escortOf)
  const actor = ctx.foes[position].cfg.name
  return {
    incoming,
    arrivals: arriveFollowers(st, ctx, incoming),
    position,
    actor,
    skillName: skillInfo(403202004).name,
  }
}
