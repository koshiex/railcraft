// Continuous reinforcements in a fixed formation. This is a damage benchmark,
// not a specific season's boss, encounter order, scoring system or Grit buff.
// https://hsr.gachabase.net/tutorials/battle/8305/pure-fiction/release?lang=en
// https://honkai-star-rail.fandom.com/wiki/Energy
// https://hsr.keqingmains.com/misc/beginner-guide/
import { creditChoir } from './choir.js'
import { endPrepare } from './nikador.js'
import { enterTarget, hpLost, copyLimit, storyFloor } from './enemy-health.js'
import { arrival, targetAt, extraState } from './targets.js'
import { invasionHP } from '../../shared/formation.js'
import { encounterTargets, refreshHP } from './elimination.js'
import { removedHP } from '../../shared/objective.js'

const round = (v) => Math.round(v * 10) / 10

// Monster_W1_Mecha01_02_Ability keeps the highest DeathType recorded
// until OnListenTurnEnd. The action step and AV delimit our reaction window.
function fortuneType(st, en, type) {
  if (en.prizeAV !== st.av || en.prizeStep !== st.steps) {
    en.prizeAV = st.av
    en.prizeStep = st.steps
    en.prizeRank = 0
  }
  let rank = 0
  if (type === 'dot') rank = 1
  else if (!['true', 'additional', 'elation'].includes(type)) {
    const slot = st._source?.slot ?? type
    if (slot === 'ult') rank = 3
    else if (['skill', 'enhancedSkill', 'fua', 'memo'].includes(slot)) rank = 2
    else if (['basic', 'enhancedBasic'].includes(slot)) rank = 1
  }
  en.prizeRank = Math.max(en.prizeRank, rank)
  return [null, 'sp', 'energy', 'both'][en.prizeRank]
}

// creditTargets has already split this damage between the actual victims.
// Record the first lethal component now. Multi-hit attacks can overkill but
// cannot hit another enemy in the same position until the action resolves.
export function creditDefeats(st, ctx, actor, type) {
  if (st.enemy.poolDamage != null) return creditChoir(st, ctx, actor, type)
  let effectiveDamage = 0,
    effectiveMain = 0
  for (let position = 0; position < ctx.enemyCount; position++) {
    const en = targetAt(st, position)
    const before = en.tracked ?? 0
    if (en.damage === before) continue
    en.tracked = en.damage
    if (en.defeat) continue
    let dealt = en.damage - before
    const hp = ctx.foes[position].cfg.maxHp
    if (!hp) continue
    if (en.copy) copyLimit(st, ctx, position)
    let excess = hpLost(en) - hp
    const floor = storyFloor(ctx, en, position, hp)
    if (floor) {
      // Keep raw hits on the timeline but never credit blocked excess
      // as damage to the health bar or an early kill.
      const blocked = Math.min(dealt, Math.max(0, excess + floor))
      en.offset = (en.offset ?? 0) + blocked
      en.storyBlocked = (en.storyBlocked ?? 0) + blocked
      excess -= blocked
      dealt -= blocked
    }
    // MCommon_Gluttony_LV2, OnHPChange. At 1:1 the damage and the
    // simultaneous loss each get at most half of pre-hit HP.
    const effective = Math.min(dealt, Math.max(0, dealt - excess) / (en.extraHP ? 2 : 1))
    if (en.extraHP) {
      en.suppressed += effective
      en.selfLoss += effective
      en.allSelfLoss = (en.allSelfLoss ?? 0) + effective
      excess += effective
    }
    if (actor != null && en.debt != null) en.debt = Math.min(hp, en.debt + ctx.debt.rate * effective)
    if (!ctx.enemyCfg.reinforcements) continue
    en.effective = (en.effective ?? 0) + effective
    if (
      position === 0 &&
      actor != null &&
      st._source?.attack &&
      ctx.foes[0].cfg.behavior === 'swarm' &&
      st.field?.slots[0] === ctx.summons?.body &&
      ctx.summons
    ) {
      const used = st._source.corrosion ?? 0
      const delta = Math.max(0, Math.min(effective, 0.01 * hp - used))
      en.corrosion = Math.min(0.15 * hp, (en.corrosion ?? 0) + delta)
      st._source.corrosion = used + delta
    }
    effectiveDamage += effective
    if (!position) effectiveMain = effective
    const prize = actor != null && ctx.foes[position].cfg.prize === 'fortune' && fortuneType(st, en, type)
    if (excess < -1e-8) continue
    const cause =
      actor == null ? { code: 'turbulence' } : (st._source ?? { code: type === 'dot' ? 'DoT' : 'trigger' })
    en.defeat = { actor, type, position, ...cause, ...(prize ? { prize } : {}) }
    ;(st.shared.defeated ??= []).push(position)
  }
  if (!ctx.enemyCfg.reinforcements) return
  st.shared.hpDamage = (st.shared.hpDamage ?? 0) + effectiveDamage
  return { effectiveDamage, effectiveMain }
}

export function defeatBatch(st, ctx) {
  const defeated = st.shared.defeated
  delete st.shared.defeated
  return defeated.map((position) => {
    const en = targetAt(st, position)
    const { actor, type, code } = en.defeat
    const extra = Math.max(0, hpLost(en) - ctx.foes[position].cfg.maxHp)
    const defeat = { type, code, number: (en.defeats ?? 0) + 1, overkill: round(extra), energy: 0 }
    if (en.defeat.burst) defeat.burst = en.defeat.burst
    if (en.defeat.statue) defeat.statue = en.defeat.statue
    if (en.defeat.awakened) defeat.awakened = en.defeat.awakened
    if (en.defeat.vesselLoss) defeat.vesselLoss = en.defeat.vesselLoss
    if (en.defeat.archerLoss) defeat.archerLoss = en.defeat.archerLoss
    const entry = {
      av: Math.round(st.av * 100) / 100,
      position,
      actor: ctx.members[actor]?.name ?? (code === 'turbulence' ? 'Эхо тьмы' : ctx.foes[position].cfg.name),
      charId: ctx.members[actor]?.charId ?? null,
      action: 'defeat',
      skillName: 'Подкрепление',
      damage: 0,
      hits: [],
      defeat,
    }
    return { ...en.defeat, entry, defeated }
  })
}

export function replaceDefeated(st, ctx, batch) {
  st.shared.defeats = (st.shared.defeats ?? 0) + batch.length
  if (st.shared.defeats >= (ctx.enemyCfg.reinforcements.goal ?? 30)) st.reachedAt ??= st.av
  // Expired statuses are kept through the defeat hook, notably the final
  // Shock or Bleed tick for Solitary Healing. Surviving neighbours keep theirs.
  const gone = batch[0].defeated
  st.enemy.dots = st.enemy.dots.filter((d) => !gone.includes(d.position ?? d.hit?.position ?? 0))
  for (const { position, entry } of batch) {
    const en = targetAt(st, position)
    en.defeats = entry.defeat.number
    refill(st, ctx, position, false)
  }
}

// The next bar belongs to the same target. Remove temporary marks and
// crowd control, keep the damage ledger, turn serial and persistent fields.
// See the phase-change tasks in Monster_W3_Death_00, Monster_W4_FireProwler_00
// and Monster_W4_Hearse_00_Ability (sources and caveats in README).
function refill(st, ctx, position, phase) {
  const en = targetAt(st, position)
  const extra = extraState(st, position)
  delete en.defeat
  delete en.prizeRank
  delete en.prizeAV
  delete en.prizeStep
  en.offset = en.damage
  en.debuffs = en.debuffs.filter((d) => d.persist)
  en.triggers = []
  en.toughness = ctx.foes[position].total
  en.broken = false
  en.inTurn = false
  Object.assign(en, arrival(ctx.foes[position], st.av))
  enterTarget(en, ctx, position, phase)
  extra.exo = 0
  delete extra.skipFrozenTurn
  delete extra.breakControl
  if (!position) delete st.shared.skipControlledTurn
}

export function takePhases(st, ctx, batch) {
  if (!ctx.enemyCfg.defeatAll) return []
  const phases = batch.filter(
    ({ position }) => ctx.foes[position].cfg.nextPhase && !targetAt(st, position).phase,
  )
  if (!phases.length) return phases
  const moving = phases.map((x) => x.position)
  st.enemy.dots = st.enemy.dots.filter((d) => !moving.includes(d.position ?? d.hit?.position ?? 0))
  for (const event of phases) {
    const { position, entry } = event
    const en = targetAt(st, position)
    const { cfg, spd } = ctx.foes[position]
    const kind = cfg.nextPhase
    refill(st, ctx, position, true)
    en.phase = 2
    endPrepare(st, en)
    delete en.nikadorFlag
    delete en.carrierTurn
    if (en.nikadorInTurn) en.nikadorTurn = 1
    delete en.nikadorInTurn
    // Dream's immediate non-attacking Skill06 is accounted for right
    // here. Its next normal action starts one full interval later.
    en.nextAv = st.av + (kind === 'dream' ? 10000 / spd : 0)
    const phase = { kind, overkill: entry.defeat.overkill, hp: cfg.maxHp, energy: [] }
    event.entry = {
      action: 'phase',
      position,
      av: st.av,
      actor: cfg.name,
      charId: null,
      damage: 0,
      hits: [],
      skillName: 'Вторая фаза',
      phase,
    }
  }
  return phases
}

// Only the final natural bar can trigger Gluttony. No death, spawn,
// phase hooks, debuff purge, turn reset or toughness refill here.
export function takeInvasions(st, ctx, batch) {
  if (!ctx.enemyCfg.defeatAll) return []
  const result = []
  for (const event of batch) {
    const { position, entry } = event
    const en = targetAt(st, position)
    const cfg = ctx.foes[position].cfg
    if (entry.phase || !cfg.gluttony || en.extraHP) continue
    const hp = invasionHP(cfg)
    if (!hp) continue
    delete en.defeat
    en.offset = en.damage
    if (en.healed) en.healingOffset = en.healed
    en.extraHP = hp
    en.suppressed = 0
    en.selfLoss = 0
    // Occupied HP scales with the maximum. This is not a new phase
    // and doesn't re-apply Aha's phase carry or initial E6 floor.
    if (en.debt != null) {
      en.entryLoss = en.debt = hp * (en.debt / cfg.maxHp)
      en.allEntries += en.entryLoss
    }
    event.entry = {
      action: 'invasion',
      position,
      av: st.av,
      actor: cfg.name,
      charId: null,
      damage: 0,
      hits: [],
      skillName: 'Заражение Ненасытности II',
      invasion: { hp, overkill: entry.defeat.overkill },
    }
    result.push(event)
  }
  if (result.length) refreshHP(st, ctx)
  return result
}

function scored(en) {
  const defeats = en.defeats ?? 0
  const effective = en.effective ?? 0
  return { defeats, effective }
}
// The public ledger uses tenths. Rounding all three values independently
// can lose a tenth when a target is overkilled by a fractional hit.
function excessDamage(raw, effective) {
  return round(Math.max(0, round(raw) - round(effective)))
}
export function positionScore(en) {
  const { defeats, effective } = scored(en)
  return { defeats, effective: round(effective), overkill: excessDamage(en.damage, effective) }
}
export function fieldProgress(st) {
  let lost = 0
  for (const en of encounterTargets(st))
    if (!en.copy && (!en.minion || en.sharedWith != null || en.minion === 'joy'))
      lost += removedHP(
        en.effective ?? 0,
        en.allEntries,
        (en.allSelfLoss ?? 0) - (en.spawnLoss ?? 0),
        en.healed,
      )
  return lost
}
export function reinforcementScore(st, ctx) {
  let defeats = 0,
    effective = 0
  let minionDamage = 0,
    minionKills = 0
  let copyDamage = 0,
    copyKills = 0
  let entryLoss = 0,
    selfLoss = 0,
    healed = 0
  for (const en of encounterTargets(st)) {
    const v = scored(en)
    effective += v.effective
    if (en.minion && en.sharedWith == null && en.minion !== 'joy') {
      minionDamage += v.effective
      minionKills += v.defeats
      continue
    }
    if (en.copy) {
      copyDamage += v.effective
      copyKills += v.defeats
      continue
    }
    entryLoss += en.allEntries ?? 0
    selfLoss += (en.allSelfLoss ?? 0) - (en.spawnLoss ?? 0)
    healed += en.healed ?? 0
    defeats += v.defeats
  }
  return {
    ...(ctx.summons || ctx.escorts ? { minionDamage: round(minionDamage), minionKills } : {}),
    ...(ctx.legion ? { copyDamage: round(copyDamage), copyKills } : {}),
    ...(ctx.enemyCfg.defeatAll && (entryLoss || selfLoss || ctx.legion || ctx.summons || ctx.escorts)
      ? { removedHP: round(removedHP(effective - copyDamage - minionDamage, entryLoss, selfLoss, healed)) }
      : {}),
    ...(healed ? { healed: round(healed) } : {}),
    ...(selfLoss ? { selfLoss: round(selfLoss) } : {}),
    ...(entryLoss ? { entryLoss: round(entryLoss) } : {}),
    ...(ctx.enemyCfg.defeatAll ? { finite: true } : {}),
    goal: ctx.enemyCfg.reinforcements.goal ?? 30,
    defeats: defeats - (st.shared.continuations ?? 0),
    ...(st.shared.continuations ? { continuations: st.shared.continuations } : {}),
    ...(st.shared.omittedHP ? { omittedHP: st.shared.omittedHP } : {}),
    effective: round(effective),
    overkill: excessDamage(st.dmg, effective),
  }
}
