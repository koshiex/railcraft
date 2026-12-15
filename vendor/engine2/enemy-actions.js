import { breakDaemon } from './daemon.js'
import { queueFeixiao, clearFeixiao } from './feixiao-boss.js'
import { markWind, clearWind } from './stormbringer.js'
import { realizePotential } from './zandar.js'
import { joyVolley } from './joy.js'
import { protectOthers } from './statue-defense.js'
import { branchType } from './twigs.js'
import { breakOven } from './overcooked.js'
import { plans } from '../../shared/enemy-plans.js'
import { attackStrength, skillInfo, energyOf } from '../../shared/attacks.js'
import { statueAction, statueGroup } from './statues.js'
import { markAim } from './aquila.js'
import { chooseTargets, pairOf, forcedTarget } from './aggro.js'
import { seats, idOf, statusOf } from './recipients.js'
import { targetAt } from './targets.js'
import { hpLost } from './enemy-health.js'
import { arriveFollowers, eliminate } from './elimination.js'

export function interruptEnemy(en, foe) {
  const plan = plans[foe.attackId]
  if (!plan) return
  if (foe.attackId === 3003010) breakOven(en)
  if (foe.attackId === 4033010) breakDaemon(en)
  if (en.windStacks) clearWind(en)
  if (en.feixiaoEvents) clearFeixiao(en)
  if (en.pursuitTarget != null) {
    delete en.pendingRetaliations
    delete en.pursuitTarget
  }
  delete en.vengeance
  delete en.stormride
  delete en.riding
  delete en.dancing
  delete en.mandate
  delete en.cover
  delete en.levels
  delete en.leafStance
  delete en.leafActor
  delete en.pendingRetaliations
  delete en.aimed
  delete en.chain
  if (plan.breakReset) en.attackTurn = 0
  // Huanlong: story flags 6–10 resume at 7. Flag 5 on entry and
  // the regular loop (1–4) both jump to the normal opening pair.
  if (foe.attackId === 8015020) en.attackTurn = en.attackTurn === 1 || en.attackTurn === 2 ? 1 : 3
  if (en.guard || (foe.attackId === 1003010 && en.aim != null)) {
    delete en.guard
    delete en.aim
    en.attackTurn = 0
  }
  if (en.heated || en.charging) {
    delete en.heated
    delete en.charging
    en.attackTurn = plan.breakCharge ?? 0
  }
  if (en.aim != null && plan.breakAim != null) {
    delete en.aim
    en.attackTurn = plan.breakAim
  }
}

export function watchSkill(st, ctx, actor) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.watching && !en.defeat) en.aim = actor
  }
}

export function protectedByMinions(st, ctx, p) {
  if (ctx.foes[p].cfg.attackId === 3003020 && targetAt(st, p).charging) return true
  return (
    !p &&
    ctx.summons?.kind === 'lances' &&
    st.field.slots[0] === ctx.summons.body &&
    st.enemy.sides.some((en) => !en.defeat)
  )
}

// The decision cursor lives on the creature, independent of its current
// position. Frozen turns, recovery delays and other lost turns skip this.
export function planTurn(en, foe) {
  const plan = plans[foe.attackId]
  const second = !!en.sanctionTurns || en.phase === 2 || en.zandarSwitches % 2 === 1
  const { opening = [], loop } = (second && plan.second) || plan
  const index = en.attackTurn ?? 0
  en.attackTurn = index + 1
  return index < opening.length ? opening[index] : loop[(index - opening.length) % loop.length]
}

// Skill-specific summoning rules. Empty report slots can be reused.
// Lances replace their predecessors without a kill or an energy reward.
export function summonGroup(st, ctx, step, position) {
  const plan = ctx.summons
  if (!step.summon || plan?.kind !== step.summon || st.field.slots[position] !== plan.body) return
  const { def } = plan
  const leaving = def.replace ? st.field.slots.slice(1) : []
  if (leaving.length)
    eliminate(
      st,
      ctx,
      st.enemy.sides.map((en) => en.position),
    )
  const empty = def.pool
    .map((id, i) => ({ id, slot: plan.body + i + 1 }))
    .filter((t) => !st.field.slots.includes(t.slot))
  let choices = empty,
    limit = def.limit ?? 4
  if (def.kind === 'statues') choices = statueGroup(st, ctx, empty)
  if (def.kind === 'branches') choices = empty.filter((t) => t.id === branchType(step))
  if (def.kind === 'guards') {
    const shooters = st.enemy.nextGunners
    choices = empty.filter((t) => t.id === (shooters ? 1002050 : 1002030))
    limit = shooters ? 2 : 1
    st.enemy.nextGunners = !shooters
  }
  const delays = def.delayParams ? skillInfo(step.id).params : (def.delays ?? [])
  const capacity = Math.min(limit, 5 - st.field.slots.length)
  const incoming = choices.slice(0, capacity).map(({ id, slot, delay }, i) => ({
    slot,
    position: st.field.slots.length + i,
    delay: delay ?? delays[i] ?? (id === 1002030 ? 0 : 1),
  }))
  if (!incoming.length) return
  return {
    incoming,
    arrivals: arriveFollowers(st, ctx, incoming),
    leaving,
    skillName: skillInfo(step.id).name,
  }
}

function restoreAllies(st, ctx, position, fraction, info) {
  const amount = (ctx.foes[position].cfg.maxHp ?? 0) * fraction
  let total = 0
  for (let i = 0; i < ctx.enemyCount; i++) {
    const en = targetAt(st, i)
    if (en.defeat || !ctx.foes[i].cfg.maxHp) continue
    const heal = Math.min(amount, Math.max(0, hpLost(en) - (en.entryLoss ?? 0) - (en.suppressed ?? 0)))
    if (!heal) continue
    en.healed = (en.healed ?? 0) + heal
    ;(info.restored ??= []).push({ position: st.field?.slots[i] ?? i, hp: heal })
    total += heal
  }
  return total
}

// Attach enough facts to explain each individual action without requiring
// a second inference pass over the final party or the final formation.
export function enemyAction(st, ctx, position, step, entry) {
  const foe = ctx.foes[position].cfg
  const en = targetAt(st, position)
  let action = typeof step === 'number' ? { id: step } : step
  if (action.summon === 'lotus' && ctx.summons?.kind === 'lotus' && ctx.enemyCount >= 3)
    action = { id: foe.attackId * 100 + 3, effect: 'delay' }
  if (action.perCharge && en.levels === 0) action = { id: action.empty, target: 'prepare' }
  const { id, target = 'aggro', effect } = action
  const { name, params, delay = 1 } = skillInfo(id)
  if (id === 801502002) en.storyUnlocked = true
  const energy = energyOf(action)
  const strength =
    attackStrength(foe) *
    (1 + (en.heated ?? 0)) *
    (1 + (en.rageBonus ?? 0)) *
    (1 + (en.leafBonus ?? 0)) *
    (1 + (en.statueBonus ?? 0)) *
    (1 + (en.devour?.bonus ?? 0)) *
    (1 + (en.potential ?? 0)) *
    (1 + (en.windBonus ?? 0))
  delete en.charging
  if (action.charge) en.charging = true
  entry.skillName = name
  const info = (entry.enemyMove = { id, attackId: foe.attackId, target, strength, energy })
  if (ctx.summons?.kind === 'statues') statueAction(st, ctx, position, action, info)
  if (id === 100402003) protectOthers(st, ctx, position, info)
  if (action.released) info.released = action.released
  if (action.prisoner != null) {
    info.captive = idOf(ctx, action.prisoner)
    info.hpScale = action.hpScale
    return { id, position, target, energy, prisoner: action.prisoner, hpScale: action.hpScale }
  }
  if (action.levels) en.levels = info.levels = action.levels
  if (action.hits) info.hits = action.hits
  if (action.helping != null) info.helping = action.helping
  if (action.guard) en.guard = true
  if (action.counter) delete en.guard
  if (action.reaction) info.reaction = true
  const interval = action.delay ?? delay
  if (interval !== 1 && !action.reaction) {
    en.nextAv = Math.max(st.av, en.nextAv + ((interval - 1) * 10000) / en.spdCur)
    info.delay = interval
  }
  if (action.feixiao) {
    entry.skillName = 'Небесные узы · дополнительный удар'
    info.feixiao = true
  } else if (id === 200501003) queueFeixiao(st, en, info)
  if (target === 'prepare') {
    if (id === 800305003) markWind(st, ctx, position, info)
    if (action.missed) info.missed = true
    if (action.stance) en.leafStance = true
    if (action.grow) {
      st.enemy.leafTurns = params[1]
      st.enemy.leafBonus = params[0]
      info.helping = st.field?.slots[0] ?? 0
    }
    if (action.drain) {
      if (!entry.recovered && foe.maxHp) {
        const amount = Math.min(
          foe.maxHp * skillInfo(foe.attackId * 100 + 2).params[0],
          Math.max(0, hpLost(en) - (en.entryLoss ?? 0)),
        )
        if (amount > 0) {
          info.healing = amount
          en.healed = (en.healed ?? 0) + amount
        }
      }
      // Enemy theft is not SP spent on a hero's skill.
      info.spLost = Math.min(st.sp, params[0])
      st.sp -= info.spLost
    }
    if (action.advanceAlly) realizePotential(st, en, info)
    if (action.buff === 'heat') en.heated = params[0]
    if (action.buff === 'fury')
      en.rageBonus = Math.min(params[0] * params[2], (en.rageBonus ?? 0) + params[0])
    if (action.heal) info.healing = restoreAllies(st, ctx, position, params[0], info)
    return
  }
  if (target === 'aim') {
    const targets =
      markAim(st, ctx, position, id) ??
      (action.pair
        ? pairOf(st, ctx, position, action.heroesOnly)
        : chooseTargets(st, ctx, {
            target: 'aggro',
            position,
            highest: action.highest,
            heroesOnly: action.heroesOnly,
          }).targets)
    if (action.pair || action.chain) {
      en.aimed = targets
      info.aimed = targets.map((i) => idOf(ctx, i))
      if (action.chain) en.chain = true
    }
    en.aim = targets[0]
    if (action.watch) en.watching = true
    info.aim = idOf(ctx, en.aim)
    return
  }
  let selected
  if (action.pair || action.chain) {
    const forced = id === 402302004 ? forcedTarget(st, ctx, position) : undefined
    selected = forced != null ? [forced] : en.aimed?.filter((i) => seats(st, ctx).includes(i))
    if (!selected?.length) selected = pairOf(st, ctx, position, action.heroesOnly)
    delete en.aimed
    delete en.aim
    delete en.chain
  }
  if (action.only) {
    selected =
      action.windTargets ??
      seats(st, ctx).flatMap((i) => {
        const c = statusOf(st, ctx, i)
        return c.threats?.[action.only] || (action.only === 'wind' && c.windShear) ? [i] : []
      })
    if (st.shared.territory != null) selected = selected.filter((i) => i === st.shared.territory)
    if (!selected.length) {
      info.missed = true
      return
    }
  }
  const divide = action.split && st.shared.territory == null ? (selected?.length ?? seats(st, ctx).length) : 1
  const levels = action.perLevel || action.perCharge ? (en.levels ?? 0) : 0
  if (action.perLevel || action.perCharge) {
    info.levels = levels
    delete en.levels
  }
  const scale = (info.scale = ((action.scale ?? params[0]) + (action.perLevel ?? 0) * levels) / divide)
  if (action.split) info.split = divide
  const hit = { id, position, target, scale, strength, energy, effect }
  // Skill02_Assist uses the same controller as Skill02. The blast
  // variant (Skill01_Assist) shares its skill ID but cannot start a band.
  if (id === 403401002 || (id === 403401004 && target === 'all')) {
    hit.corrosionId = 403401002
    hit.phase = en.phase ?? 1
  }
  if (action.priority) hit.marked = ctx.members.findIndex((m) => m.charId === action.priority)
  if (selected) {
    hit.selected = selected
    info.aimed = selected.map((i) => idOf(ctx, i))
  }
  if (target === 'blast') info.adjacent = hit.adjacent = action.adjacent ?? params[1] ?? scale
  if (action.adjacentEnergy != null) info.adjacentEnergy = hit.adjacentEnergy = action.adjacentEnergy
  if (action.sweep) info.sweep = hit.sweep = action.sweep
  if (action.avoid) hit.avoid = action.avoid
  if (action.fish) {
    hit.fish = true
    hit.effect = { ...effect, key: 'incoming:defDown@fish' + (st.field?.slots[position] ?? position) }
  }
  if (action.prefer) hit.prefer = action.prefer
  if (action.shockTrigger) hit.shockTrigger = true
  if (action.release) hit.release = true
  if (action.heroesOnly) hit.heroesOnly = true
  if (action.force != null) hit.locked = action.force
  if (action.bonus)
    hit.bonus = {
      kind: action.bonus,
      scale: params[action.bonus === 'freeze' || action.bonus === 'fear' ? 2 : 1],
      energy: action.bonus === 'fear' ? 0 : energy,
    }
  if (action.bounces) info.bounces = hit.bounces = action.perCharge ? levels : action.bounces
  if (action.joy) joyVolley(st, ctx, hit, info)
  if (action.bliss) hit.spiral = info
  if (action.repeat) info.repeat = hit.repeat = true
  if (action.locked && en.aim != null) {
    hit.locked = en.aim
    if (!action.keepAim) {
      delete en.aim
      delete en.watching
    }
  }
  return hit
}
