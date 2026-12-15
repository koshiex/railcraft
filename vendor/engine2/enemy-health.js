// Elation Debt occupies the top of the original HP bar. Neither occupation
// nor its initial HP loss is a damage event or a change to Max HP.
// https://www.prydwen.gg/star-rail/characters/aha/
// https://github.com/DimbreathBot/TurnBasedGameData/blob/957e082a26122ad5a9f41d7b7746a363c7fcef25/Config/ConfigAbility/Avatar/Avatar_Nihilux_10_Ability.json#L4321-L4660
import { fixedLimit } from './hp-limit.js'
import { clearWind } from './stormbringer.js'
import { targetAt } from './targets.js'
const round = (v) => Math.round(v * 10) / 10

export function debtRules(ctx) {
  if (!ctx.hasEnemyHP) return
  const aha = ctx.members.find((m) => m.charId === '1511')
  if (!aha) return
  const data = ctx.data.characters[aha.charId]
  const [rate, carry, cap] = data.skills.find((s) => s.id === '151131').params[0]
  return {
    rate,
    carry,
    cap,
    floor: aha.eidolon >= 6 ? data.eidolons.find((e) => e.rank === 6).params[0] : 0,
  }
}

export function enterTarget(en, ctx, position, phase = false) {
  delete en.statueBarrier
  delete en.statueBonus
  delete en.statuePower
  delete en.statueTurns
  delete en.vesselKills
  delete en.vesselPower
  delete en.leafStance
  delete en.pursuitTarget
  delete en.pursued
  delete en.whispers
  delete en.leafActor
  delete en.leafTurns
  delete en.leafBonus
  delete en.ovenHeat
  delete en.ovenReady
  delete en.ovenCharging
  delete en.attackTurn
  delete en.storyUnlocked
  delete en.daemonFlag
  delete en.duelHaste
  delete en.hypeHaste
  delete en.hypeElation
  delete en.hypeEnjoy
  delete en.hypeSweep
  delete en.daemonRestart
  delete en.filth
  delete en.sanctionOwn
  delete en.sanctionTurns
  delete en.sanctionCharge
  delete en.aim
  delete en.mandate
  delete en.soda
  delete en.dance
  delete en.dancing
  delete en.rideCooldown
  delete en.eagleReady
  delete en.stormride
  delete en.riding
  delete en.cover
  delete en.guard
  delete en.levels
  delete en.beaconFallen
  delete en.pendingRetaliations
  delete en.attackers
  delete en.chain
  delete en.aimed
  delete en.nextGunners
  delete en.watching
  delete en.heated
  delete en.potential
  delete en.maraHaste
  delete en.reborn
  delete en.rebirthRemoved
  delete en.vengeance
  delete en.feixiaoEvents
  delete en.lycanHaste
  delete en.lycanCount
  delete en.lycanUntil
  delete en.lycanNext
  if (en.windStacks) clearWind(en)
  delete en.charging
  delete en.rageBonus
  if (en.healed) en.healingOffset = en.healed
  if (en.selfLoss) en.selfLoss = 0
  if (ctx.foes[position].cfg.behavior === 'sam') {
    en.selfLoss = 0
    en.samEnergy = 0
    en.samWindow = false
    en.samStep = 0
  }
  const hp = ctx.foes[position].cfg.maxHp
  if (!ctx.debt || !hp) return
  const { floor, carry, cap } = ctx.debt
  const transferred = phase ? Math.min((en.debt ?? 0) * carry, hp * (floor || cap)) : 0
  en.entryLoss = en.debt = Math.max(transferred, hp * floor)
  en.allEntries = (en.allEntries ?? 0) + en.entryLoss
}

export function hpLost(en) {
  return (
    en.damage +
    (en.poolDamage ?? 0) -
    (en.offset ?? 0) +
    (en.entryLoss ?? 0) +
    (en.selfLoss ?? 0) -
    ((en.healed ?? 0) - (en.healingOffset ?? 0))
  )
}

// 4012060, BlackBlood. Restrict the owner's recoverable HP. A change
// in occupied HP is neither a healing event nor an attack / HP payment.
export function copyLimit(st, ctx, position, dismissed = false) {
  const { copyOf, maxHp } = ctx.foes[position].cfg
  const pool = st.custom[ctx.members[copyOf].charId]
  const left = dismissed ? 0 : Math.max(0, maxHp - hpLost(targetAt(st, position)))
  if (left < 1e-8) {
    fixedLimit(pool)
    delete pool.hearseSign
    return
  }
  fixedLimit(pool, 1 - (0.5 * left) / maxHp)
}

// Enemy-paid HP and environmental losses are neither a character hit nor
// an overkill packet. An explicit reason permits an uncredited lethal loss.
export function loseEnemyHP(st, ctx, position, ratio, reason) {
  return deductEnemyHP(st, ctx, position, (ctx.foes[position].cfg.maxHp ?? 0) * ratio, reason)
}

// Absolute damage is already known after mitigation. Dividing it by max
// HP and multiplying back can credit more HP loss than the hit delivered.
export function deductEnemyHP(st, ctx, position, requested, reason) {
  const en = targetAt(st, position)
  const hp = ctx.foes[position].cfg.maxHp
  if (!hp || en.defeat) return 0
  const available = hp - hpLost(en)
  const floor = storyFloor(ctx, en, position, hp)
  const amount = Math.min(requested, Math.max(0, available - (floor || (reason ? 0 : 1))))
  if (!amount) return 0
  en.selfLoss = (en.selfLoss ?? 0) + amount
  en.allSelfLoss = (en.allSelfLoss ?? 0) + amount
  if (reason && ctx.enemyCfg.reinforcements && available - amount <= 1e-8) {
    en.defeat = { actor: null, position, type: reason, code: reason }
    ;(st.shared.defeated ??= []).push(position)
  }
  return amount
}
// Mainline 8015020 starts phase one with a plot HP floor until Skill02.
// Weekly 8015021 has no such modifier. Keep passive benchmarks unchanged.
export function storyFloor(ctx, en, p, hp) {
  return ctx.individualAttacks &&
    ctx.enemyCfg.reinforcements &&
    ctx.foes[p].cfg.attackId === 8015020 &&
    !en.storyUnlocked &&
    !en.extraHP
    ? 0.3 * hp
    : 0
}

export function targetHealth(en, maxHp) {
  if (!maxHp) return {}
  const result = { hpLeft: en.eliminated ? 0 : round(Math.max(0, maxHp - hpLost(en))) }
  if (en.storyBlocked) result.storyBlocked = round(en.storyBlocked)
  if (en.healed) result.healed = round(en.healed)
  if (en.allSelfLoss) result.selfLoss = round(en.allSelfLoss)
  if (en.debt != null) result.debt = { occupied: round(en.debt), entryLoss: round(en.allEntries) }
  return result
}
