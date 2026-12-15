// Cyclonic Swarm Mother and Mirage Fizzle Kid. Monster_W4_Unicorn_01 and
// Monster_SW_Minion01_03 at 957e082, including BattleEvent 20022.
// https://honkai-star-rail.fandom.com/wiki/Cyclonic_Swarm_Mother
// https://honkai-star-rail.fandom.com/wiki/Mirage_Fizzle_Kid
import { skillInfo } from '../../shared/attacks.js'
import { loseEnemyHP } from './enemy-health.js'
import { extraState, targetAt } from './targets.js'
import { seats } from './recipients.js'

const mother = 4053020,
  child = 4052020
const incubate = 405302003,
  rain = 405302004,
  hatch = 405302005
const follow = 405202001,
  rush = 405202002
const [earlyDelay, earlyHealth, delayPerRush, capacity, cost, reduction, weak] = skillInfo(incubate).params
const [, earlyCount] = skillInfo(405302006).params
const [cooldown] = skillInfo(rush).params

function kids(st, ctx) {
  return ctx.foes.flatMap(({ cfg }, p) => (cfg.attackId === child && !targetAt(st, p).defeat ? [p] : []))
}

// UltraReady locks all seven weaknesses until the last child dies.
// A full field at hatch time may still contain early hatchlings.
function chooseLoop(en, active) {
  if (active) {
    en.broodRain = true
    en.attackTurn = 2
  } else {
    delete en.broodRain
    en.attackTurn = 0
  }
}

function birth(st, ctx, p, early, broken = false) {
  const en = targetAt(st, p)
  const remaining = en.broodEggs
  const attempts = early && !broken ? Math.min(remaining, earlyCount) : remaining
  const count = Math.min(attempts, 5 - ctx.enemyCount)
  en.broodEggs -= attempts
  const brood = { kind: 'hatch', count, eggs: en.broodEggs }
  if (early) {
    brood.early = true
    if (broken) {
      brood.broken = true
      en.broodCracked = true
    }
    brood.paid = loseEnemyHP(st, ctx, p, cost)
    en.broodAt += (delayPerRush * 10000) / ctx.foes[p].spd
    en.nextAv = brood.at = en.broodAt
  } else {
    delete en.broodAt
    delete en.broodCracked
    delete en.broodEggs
    chooseLoop(en, count > 0 || kids(st, ctx).length > 0)
    en.nextAv = st.av
  }
  return { id: hatch, target: 'prepare', summon: 'brood', reaction: !early || broken, brood, remaining }
}

// The egg counter selects Last, First on an early hatch. Full-term
// eggs 4 and 3 instead spawn beside the caster. Keep the focus at 0
// even if the mother is on a flank in the selected formation.
export function broodSpawn(st, ctx, p, step, empty) {
  const { early, count } = step.brood
  const n = Math.min(count, empty.length)
  const total = ctx.enemyCount + n
  // An open pair is always right, left. A side focus leaves only one
  // adjacent position available on the mother's own flank.
  const near = !early && step.remaining > 2
  const open = Array.from({ length: total - 1 }, (_, j) => j + 1)
  const order = near ? (p ? [p + 2, p + 1] : [2, 1]) : []
  const chosen = [...new Set([...order, ...open.reverse()])].filter((q) => q < total).slice(0, n)
  step.brood.count = n
  return chosen.map((position, j) => ({
    slot: empty[j],
    position,
    delay: early ? earlyDelay : 1,
    ...(early && { loss: 1 - earlyHealth }),
  }))
}

export function broodArrival(st, ctx, step, change) {
  for (const { slot } of change.incoming) {
    const en = targetAt(st, st.field.slots.indexOf(slot))
    if (!step.brood.early) en.broodBarrier = true
    else {
      st.shared.localModifiers = true
      en.debuffs.push({
        key: 'brood:weak',
        label: 'Слабыш',
        stat: 'defShred',
        value: weak,
        stacks: 1,
        local: true,
        passive: true,
      })
    }
  }
}

// Monster_SW_Minion01_03_CommandMark pauses the commander's turn.
// Breaking it, losing its mark or losing the last follower releases it
// and grants the current dark team one action of command cooldown.
function release(st, ctx, en) {
  delete en.broodLeader
  delete en.aim
  if (!en.defeat) en.nextAv = st.av + (10000 * (1 + (en.broken ? 0.25 : 0))) / en.spdCur
  for (let p = 0; p < ctx.enemyCount; p++) {
    const unit = targetAt(st, p)
    if (!unit.defeat) unit.broodUntil = unit.turns + cooldown
  }
}

function leaderOf(st, ctx, live) {
  for (const p of live) {
    const en = targetAt(st, p)
    if (!en.broodLeader) continue
    if (
      !en.broken &&
      live.length >= 2 &&
      seats(st, ctx).includes(en.aim) &&
      (st.shared.territory == null || st.shared.territory === en.aim)
    )
      return en
    release(st, ctx, en)
  }
}

function childStep(st, ctx, p, step) {
  const en = targetAt(st, p)
  const live = kids(st, ctx)
  const commander = leaderOf(st, ctx, live)
  if (commander) {
    const [first, second] = skillInfo(follow).params
    return { id: follow, hits: 2, scale: first + second, force: commander.aim, brood: { kind: 'follow' } }
  }
  if (live.length < 2) return step
  for (let q = 0; q < ctx.enemyCount; q++) {
    const unit = targetAt(st, q)
    if (unit.turns - Number(!!unit.inTurn) < unit.broodUntil) return step
  }
  en.broodLeader = true
  en.dance = 0
  en.nextAv = Number.MAX_SAFE_INTEGER
  return { id: rush, target: 'aim', brood: { kind: 'rush' } }
}

export function broodStep(st, ctx, p, step) {
  const id = typeof step === 'number' ? step : step.id
  if (id === follow) return childStep(st, ctx, p, step)
  const en = targetAt(st, p)
  if (id === incubate) {
    en.broodAt = st.av + (step.delay * 10000) / ctx.foes[p].spd
    en.broodEggs = capacity
    en.nextAv = en.broodAt
    return { ...step, delay: 1, brood: { kind: 'incubate', at: en.broodAt, eggs: capacity } }
  }
  if (id !== rain) return step
  if (en.broodAt != null) return birth(st, ctx, p, true)
  return { ...step, hits: 5, brood: { kind: 'rain' } }
}

// Phase1 of BattleEvent 20022 dispels control. ExitBreakState and
// ResetStance are conditional on Break. A partial bar stays partial.
function recover(st, ctx, p) {
  const en = targetAt(st, p)
  const extra = extraState(st, p)
  delete extra.breakControl
  delete extra.skipFrozenTurn
  delete extra.skipControlledTurn
  for (const hero of Object.values(st.custom)) {
    if (Array.isArray(hero.frozen) && hero.frozen[p]) hero.frozen[p] = 0
  }
  if (!p) for (const id of [1104, 1209]) if (st.custom[id]) delete st.custom[id].freeze
  const original = en.debuffs.length
  en.debuffs = en.debuffs.filter(
    (d) => !d.untilRecovery && d.key !== 'welt:prison' && d.key !== 'break:prison',
  )
  if (original !== en.debuffs.length) {
    const slow = en.debuffs.reduce((v, d) => v + (d.stat === 'slow' ? d.value * d.stacks : d.slow || 0), 0)
    en.spdCur = Math.max(1, ctx.foes[p].spd * (1 - slow))
  }
  if (!en.broken) return
  en.broken = false
  en.toughness = ctx.foes[p].total
  extra.exo = 0
  for (const trigger of en.triggers ?? []) trigger.used = false
}

export function insertBrood(st, ctx) {
  for (const [p, { cfg }] of ctx.foes.entries()) {
    const en = targetAt(st, p)
    if (cfg.attackId === child && en.broodLeader) leaderOf(st, ctx, kids(st, ctx))
    if (cfg.attackId !== mother || en.defeat || en.broodAt == null) continue
    if (en.broken && !en.broodCracked) return { p, step: birth(st, ctx, p, true, true) }
    // Respite or an external action advance can overtake the event.
    // Enemy slows and control cannot push the independent event back.
    en.nextAv = Math.min(en.nextAv, en.broodAt)
    if (st.av < en.broodAt - 1e-9) continue
    recover(st, ctx, p)
    return { p, step: birth(st, ctx, p, false) }
  }
}

export function broodLoss(st, ctx) {
  for (const q of st.shared.defeated ?? []) {
    const dead = targetAt(st, q)
    if (dead.broodLeader) release(st, ctx, dead)
  }
  const live = kids(st, ctx)
  if (live.length) {
    leaderOf(st, ctx, live)
    return
  }
  for (const [p, { cfg }] of ctx.foes.entries()) {
    const en = targetAt(st, p)
    if (cfg.attackId === mother && en.broodRain) chooseLoop(en, false)
  }
}

export function broodProtected(st, ctx, p) {
  const en = targetAt(st, p)
  return !!(en.broodBarrier || en.broodRain)
}

// BlockDamageExcludeDot lasts through the entire attack including
// further hits and break checks. Only the recipients that blocked pay
// for their own barrier. Natural DoT ticks never consume one.
const blocks = new WeakMap()
export function broodAfter(st, ctx, entry) {
  for (const key of [entry, ...entry.hits]) {
    const blocked = blocks.get(key)
    if (!blocked) continue
    for (const slot of blocked) {
      const p = st.field.slots.indexOf(slot)
      if (p >= 0) delete targetAt(st, p).broodBarrier
      if (!(entry.barriers ??= []).includes(slot)) entry.barriers.push(slot)
    }
    blocks.delete(key)
  }
}

export function broodDamage(st, ctx, type, damage, hit, result, entry) {
  if (type === 'dot' || !(damage > 0)) return damage
  const multiplier = (p) => {
    const en = targetAt(st, p)
    if (en.broodBarrier && entry) {
      const blocked = blocks.get(entry) ?? new Set()
      blocked.add(st.field.slots[p])
      blocks.set(entry, blocked)
      return 0
    }
    return en.broodAt != null && type !== 'echo' && type !== 'true' ? 1 - reduction : 1
  }
  let ratio
  if (result?.positions) {
    const adjusted = result.positions.map((p, i) =>
      result.portions[i] > 0 ? result.portions[i] * multiplier(p) : 0,
    )
    ratio = adjusted.reduce((a, b) => a + b, 0)
    if (ratio > 0 && ratio < 1 - 1e-12) result.portions = adjusted.map((v) => v / ratio)
  } else ratio = multiplier(result?.position ?? hit?.position ?? 0)
  if (ratio >= 1 - 1e-12) return damage
  damage *= ratio
  if (result) {
    if (result.total != null) result.total = damage
    if (result.per != null) result.per = damage / (result.targets || 1)
    if (result.factors) result.factors.final *= ratio
  }
  return damage
}
