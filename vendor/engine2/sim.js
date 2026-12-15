// engine2/sim.js —— 通用战斗模拟（行动值时间轴 + 战技点 + 能量 + buff + 韧性/击破 + DoT + 追加攻击）
// 设计：静态上下文 ctx（kit、面板、解析后的效果/技能段）与可深拷贝的动态状态 state 分离，
// 以便 search.js 做 beam search。state 只含纯 JSON 数据；时间轴日志用共享的不可变链表。
import { criteria } from './stats.js'
import { supportPlan, preferredAlly } from './allies.js'
import { priorityAction, sequenceSteps } from '../../shared/strategy.js'
import {
  creditDefeats,
  defeatBatch,
  takePhases,
  takeInvasions,
  replaceDefeated,
  positionScore,
  reinforcementScore,
} from './reinforcements.js'
import { debtRules, targetHealth, loseEnemyHP } from './enemy-health.js'
import {
  vengeance,
  potentialHeal,
  insertReversal,
  changeMode,
  callWarriors,
  creationTime,
  lostFollowers,
  wakeZandar,
  tideTurn,
} from './zandar.js'
import {
  replicate,
  breakReplication,
  shouldReplicate,
  swarmInfo,
  swarmHit,
  stingAction,
  swarmTurn,
  dropReplication,
} from './swarm.js'
import {
  scriptedLegion,
  nextNikador,
  nikadorHit,
  afterNikadorHit,
  glory,
  raiseGlory,
  titanLayers,
} from './nikador.js'
import { transferRatio } from '../../shared/legion.js'
import { carrierTurn, releaseOwners } from './hearse.js'
import { cycleEnd, spentCycles } from '../../shared/objective.js'
import {
  atVolley,
  combatView,
  spawnFormation,
  startNextWave,
  eliminate,
  encounterTargets,
  originalPositions,
  prepareVariants,
  reserveSummons,
} from './elimination.js'
import { layers, armorDelay } from '../../shared/protection.js'
import { shellVulnerability, armorMultiplier, damageArmor, restoreArmor } from './war-armor.js'
import {
  scriptedSam,
  protectedSam,
  samTurn,
  paySamHP,
  samHit,
  samLoss,
  paidDamage,
  afterSamAttack,
  samTrace,
} from './sam.js'
import { echo, gainEcho, triggerEcho } from './turbulence.js'
import { grantAntinomy, useAntinomy, expireAntinomy } from './antinomy.js'
import { consumeHp, drainSprite } from './health.js'
import { hypeMoment, hypeAction, expireHype, enjoyed, insertHype } from './hype.js'
import {
  duelPlan,
  duelTimerBonus,
  duelTarget,
  duelBonus,
  challenge,
  challengerFactor,
  personalMorale,
  enemyMorale,
  resolveDuel,
} from './duel.js'
import { daemonPlan, daemonStep, absorbFilth, filthReceipt } from './daemon.js'
import { recoverCorrosion, corroded, primeCorrosion, absorbCorroded } from './corrosion.js'
import { applyEnemyDot, tickEnemyDot } from './enemy-dots.js'
import { damagePlan, applyLoss, dismissIfDefeated } from './incoming.js'
import { plans as enemyPlans } from '../../shared/enemy-plans.js'
import { linkReinforcements, renewSupport, coverAttack, provoke } from './enemy-reactions.js'
import { hasPlannedAttacks, knownAttack, automatic, skillInfo, bossSkill } from '../../shared/attacks.js'
import { vesselStep, vesselSpawn, vesselLoss, clearVessels, breakVessels, restoreVessels } from './vessels.js'
import {
  onDreamCast,
  beginNight,
  dreamStep,
  breakDream,
  insertDream,
  tombSpawn,
  tombLoss,
} from './captivity.js'
import { amplifyEntangle, applyMark, clearAquila, clearOronyx, resetMarks } from './aquila.js'
import { statuePlan, shatterStatues, tickStatue } from './statues.js'
import { nextFeixiao, takeFeixiao } from './feixiao-boss.js'
import {
  lycanTurn,
  lycanHit,
  lycanDeath,
  lycanAttack,
  insertLycan,
  breakLycan,
  lycanPlan,
  endLycan,
  nextLycan,
} from './lycan.js'
import { windSkill, registerWind, clearWind } from './stormbringer.js'
import { expirePrana } from './hp-limit.js'
import { reviveSoldiers } from './rebirth.js'
import { joyForm, prepareDivisions, joyEffect, consumeBliss, spiral } from './joy.js'
import {
  dominate,
  dispelDomination,
  forcedStrike,
  afterDominatedTurn,
  pursuit,
  pursuitReady,
} from './kafka.js'
import { devourAction, devourDeath, devourHit, devourPlan } from './devour.js'
import { broodStep, insertBrood, broodArrival, broodSpawn, broodLoss, broodAfter } from './brood.js'
import { adjustDamage, preventBreak } from './target-rules.js'
import { addChoirLayer, openChoir, perform } from './choir.js'
import { stripStatue } from './statue-defense.js'
import { beaconFactor, feedBeacon } from './beacon.js'
import { alliesHit, allyStep, ride } from './hall-allies.js'
import { tickCocoon } from './cocoon.js'
import { resolveKnockdowns } from './knockdown.js'
import { twigPlan, outrageBasic } from './twigs.js'
import { onOvenHit, insertOven, ovenPlan, detonate } from './overcooked.js'
import { armStep, freeCaptive, lostArm } from './svarog.js'
import { escortStep, escortSpawn, escortLoss, escortLeaving, queueArchers } from './escort.js'
import { departures, markDepartures, invite } from './escort-ledger.js'
import { burstFollowers, burstEscorts, tickSoda, reflectDrink } from './enemy-bursts.js'
import { fishTargets } from './aggro.js'
import { observers, afterSkill as sanctionCast, dread, admit, discharge } from './gatekeeper.js'
import {
  planTurn,
  enemyAction,
  summonGroup,
  interruptEnemy,
  watchSkill,
  protectedByMinions,
} from './enemy-actions.js'
import {
  statusAction,
  detonateStatuses,
  activeDots,
  afterStruck,
  mandated,
  isPeriodic,
} from './enemy-conditions.js'
import { incapacitated, inflict, lostTurn, releaseImprisonment, controlReleased } from './enemy-effects.js'
import { ultimateCost, resource, snapshot } from './telemetry.js'
import { applySpriteEffect, removeSpriteEffect, spriteEffects, spriteOverflow } from './sprite-buffs.js'
import { prepareCone, configureCones, waveCone } from './cones.js'
import {
  castRelics,
  afterRelics,
  turnRelics,
  enterRelics,
  spentRelics,
  resetDuke,
  followUpHit,
  checkElationGear,
} from './relic-events.js'
import { sampleHit } from './random.js'
import { recipient, identityOf, ownerOf, isSpirit, buffsOf, petTimer, statusOf } from './recipients.js'
import { chooseTargets, weightedTarget } from './aggro.js'
import { sampleBounces } from './bounces.js'
import {
  attackPositions,
  copySide,
  creditTargets,
  delay,
  distributeHit,
  extraState,
  openExo,
  targetAt,
  updateSpeed,
} from './targets.js'
import { perTargetWeights, splitAttack } from './hit-splits.js'
import { addBreakStatus, rollBreakStatus, stackEntanglement, tickControl } from './break-status.js'
import {
  configureGear,
  frozenAt,
  recipientDebuffs,
  liveGear,
  incomingGear,
  ultimateGear,
  gearAfterCast,
  navigatorCharge,
  smithShred,
} from './equipment.js'
import {
  elationBase,
  jokeRegion,
  normalHit,
  elationHit,
  critRegion,
  defenseRegion,
  resistanceRegion,
  breakHit,
  superBreakHit,
  clamp,
} from './formula.js'
import { computeStatsWith, composeStats, publicStats } from './stats.js'
import { collectEffects, skillParams, isPanelEffect, INSTANT_STATS } from './effects.js'

export const specialResources = new Set(['1308', '1220', '1506', '1511', '1407', '1415', '1408'])
export var ACTION_SLOTS = {
  basic: 'A',
  skill: 'E',
  ult: 'Q',
  enhancedBasic: 'A+',
  enhancedSkill: 'E+',
  elation: 'X',
  memo: 'M',
}
var CODE_NAME = {
  A: 'basic',
  E: 'skill',
  Q: 'ult',
  F: 'fua',
  M: 'memo',
  'A+': 'enhancedBasic',
  'E+': 'enhancedSkill',
  X: 'elation',
}
export var BYTYPE_KEYS = ['basic', 'skill', 'ult', 'fua', 'dot', 'break', 'elation', 'true', 'memo']
var TRIGGER_OF_SLOT = {
  basic: 'onBasic',
  enhancedBasic: 'onBasic',
  skill: 'onSkill',
  enhancedSkill: 'onSkill',
  ult: 'onUlt',
}
var SKILL_SPECIFIC_SLOTS = {
  basic: 1,
  skill: 1,
  ult: 1,
  enhancedBasic: 1,
  enhancedSkill: 1,
  elation: 1,
  memo: 1,
}

function num(v, d) {
  v = Number(v)
  return isFinite(v) ? v : d
}

// ---------------------------------------------------------------------------
// 静态上下文
// ---------------------------------------------------------------------------
export function buildContext(data, cfg, overrides) {
  overrides = overrides || {}
  var battle = cfg.battle || {}
  var opts = cfg.options || {}
  var enemy = cfg.enemy || {}
  if (enemy.defeatAll)
    enemy = {
      ...enemy,
      reinforcements: { goal: (enemy.count ?? 1) + (enemy.nextWave?.foes.length ?? 0), energy: 10 },
    }
  var warnings = []
  var ctx = {
    data: data,
    cfg: cfg,
    opts: opts,
    enemyCfg: enemy,
    warnings: warnings,
    battle: {
      targetDamage: battle.targetDamage,
      cycles: num(battle.cycles, 3),
      firstCycleAV: num(battle.firstCycleAV, 150),
      avPerCycle: num(battle.avPerCycle, 100),
      startSP: num(battle.startSP, 3),
      maxSP: num(battle.maxSP, 5),
      startEnergyPct: num(battle.startEnergyPct, 0.5),
      startHpPct: battle.startHpPct,
      stopOnLethal: battle.stopOnLethal,
    },
    members: [],
    mainC: 0,
  }
  ctx.totalAV = ctx.battle.firstCycleAV + Math.max(0, ctx.battle.cycles - 1) * ctx.battle.avPerCycle
  ctx.enemyCount = clamp(Math.round(num(enemy.count, 1)), 1, 5)
  ctx.enemyLevel = num(enemy.level, 95)
  ctx.enemyToughness = Math.max(0, num(enemy.toughness, 160))
  ctx.totalToughness = ctx.enemyToughness * (enemy.bars ?? 1)
  ctx.enemySpd = Math.max(1, num(enemy.spd, 132))
  ctx.enemyWeak = {}
  ;(enemy.weak || []).forEach(function (w) {
    ctx.enemyWeak[w] = 1
  })
  // A null neighbour follows the focus when the user edits it. The static
  // descriptors are shared between branches, their clocks and HP are not.
  const primary = {
    cfg: enemy,
    level: ctx.enemyLevel,
    spd: ctx.enemySpd,
    toughness: ctx.enemyToughness,
    total: ctx.totalToughness,
    weak: ctx.enemyWeak,
  }
  const describe = (cfg) =>
    cfg
      ? {
          cfg,
          level: cfg.level,
          spd: cfg.spd,
          toughness: cfg.toughness,
          total: cfg.toughness * (cfg.bars ?? 1),
          weak: Object.fromEntries(cfg.weak.map((k) => [k, 1])),
        }
      : primary
  ctx.foes = Array.from({ length: ctx.enemyCount }, (_, p) => describe(enemy.sides?.[p - 1]))
  ctx.allFoes = enemy.nextWave ? ctx.foes.concat(enemy.nextWave.foes.map(describe)) : ctx.foes
  if (enemy.defeatAll) reserveSummons(ctx, describe)
  if (enemy.turbulence === 'echo') {
    ctx.echo = echo(ctx)
    ctx.allAmounts =
      enemy.nextWave || ctx.legion || ctx.summons || ctx.escorts
        ? echo({ foes: ctx.allFoes }).amounts
        : ctx.echo.amounts
  }
  ctx.individualAttacks = hasPlannedAttacks(enemy)
  ctx.hasCorrosion =
    ctx.individualAttacks &&
    ctx.allFoes.some((f) =>
      [403201002, 403205002, 4033010, 4033020, 4033030, 4034010, 4063010].includes(f.cfg.attackId),
    )
  ctx.hasFeixiao = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 2005010)
  ctx.hasHype = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 5013010)
  ctx.hasLycan = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 2033010)
  ctx.hasBeacon = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 8033020)
  ctx.hasAllies =
    ctx.individualAttacks &&
    ctx.allFoes.some((f) => [4053010, 4052010, 4053020, 4052020, 3002030, 402201001].includes(f.cfg.attackId))
  ctx.hasVessels = !!ctx.escorts && ctx.allFoes.some((f) => f.cfg.attackId === 4034010)
  ctx.hasMara =
    ctx.individualAttacks &&
    !!ctx.enemyCfg.reinforcements &&
    ctx.allFoes.some((f) => f.cfg.attackId === 2022010)
  ctx.hasStatues = ctx.summons?.kind === 'statues'
  ctx.hasBarriers =
    ctx.hasStatues || (ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 1004020))
  ctx.hasDream = !!ctx.escorts && ctx.allFoes.some((f) => f.cfg.attackId === 3014020)
  ctx.hasJoy = ctx.individualAttacks && ctx.allFoes.some((f) => joyForm(f.cfg.attackId))
  ctx.hasDevour = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 5023020)
  ctx.hasBrood = !!ctx.escorts && ctx.allFoes.some((f) => f.cfg.attackId === 4053020)
  ctx.adjustDamage = ctx.hasDream || ctx.hasBrood || ctx.hasBarriers
  ctx.hasMarks =
    ctx.individualAttacks && ctx.allFoes.some((f) => [402301001, 402302001].includes(f.cfg.attackId))
  ctx.hasOven = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 3003010)
  ctx.hasGate = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 2013010)
  ctx.hasGuards =
    ctx.individualAttacks &&
    ctx.allFoes.some((f) =>
      [1003010, 2022080, 3003030, 4033030, 4034010, 4063010, 8033020, 800304016].includes(f.cfg.attackId),
    )
  ctx.hasKafka = ctx.individualAttacks && ctx.allFoes.some((f) => f.cfg.attackId === 2004010)
  ctx.retaliates =
    ctx.hasKafka ||
    (ctx.individualAttacks &&
      ctx.allFoes.some((f) => f.cfg.attackId === 4063010 || f.cfg.attackId === 2022080 || f.cfg.reactive))
  ctx.usesAggro =
    ctx.individualAttacks ||
    weightedTarget(enemy.incoming?.target) ||
    (enemy.attacks !== 'off' &&
      !enemy.incoming &&
      ctx.allFoes.some(
        (f) =>
          (['sam', 'swarm'].includes(f.cfg.behavior) || f.cfg.nextPhase === 'legion') && f.cfg.scriptAttack,
      ))
  ctx.hasArmor = ctx.allFoes.some((f) => f.cfg.protection)
  ctx.hasLayers = ctx.allFoes.some((f) => layers[f.cfg.protection])
  ctx.mixedEnemies = ctx.allFoes.some((f) => f !== primary)
  ctx.hasEnemyHP = ctx.allFoes.some((f) => f.cfg.maxHp)

  ;(cfg.team || []).forEach(function (member) {
    var ch0 = data.characters[member.charId]
    if (!ch0) {
      warnings.push('未知角色 ' + member.charId + '，已跳过')
      return
    }
    // An off-Path cone grants base stats only. Hide the cone from kit
    // patches, event hooks, aggro and party effects before resolving them.
    const worn = member.lightcone
    const path = data.lightcones[worn?.id]?.path
    const inactive = path && path !== ch0.path
    if (inactive) member = { ...member, lightcone: null }
    var ov = overrides[member.charId] || null
    var ch = ch0
    if (ov && typeof ov.patchKit === 'function') {
      member = { ...member }
      ch = ov.patchKit(JSON.parse(JSON.stringify(ch0)), member, ctx) || ch0
    }
    const cone = prepareCone(data, ch, member, ov?.hooks ?? {})
    member = cone.member
    // patchKit 后的 kit 需要被 computeStats / collectEffects 使用 → 用浅层替换的数据视图
    var dview =
      ch === ch0
        ? data
        : Object.assign({}, data, {
            characters: Object.assign(
              {},
              data.characters,
              (function () {
                var o = {}
                o[member.charId] = ch
                return o
              })(),
            ),
          })
    const withBase = inactive ? { ...member, lightcone: worn } : member
    var panel = computeStatsWith(dview, withBase, { ignoreConditions: !!opts.ignoreConditions })
    panel._warnings.forEach(function (w) {
      warnings.push(ch.name + '：' + w)
    })
    var effs = collectEffects(dview, member, { ignoreConditions: !!opts.ignoreConditions })
    var policy = Object.assign({ mode: 'auto', ultMode: 'asap', fuaPerTurn: null }, member.policy || {})
    var m = {
      idx: ctx.members.length,
      charId: member.charId,
      name: ch.name,
      ch: ch,
      member: member,
      panel: panel,
      panelComposed: composeStats(panel._base, panel._bag, ch.element),
      level: num(member.level, 80),
      element: ch.element,
      energyMax: num(ch.energyMax, 120) || 120,
      effects: effs.list.filter(function (e) {
        return !isPanelEffect(e)
      }),
      policy: policy,
      sequence: policy.mode === 'sequence' ? sequenceSteps(policy.sequence || 'EA') : null,
      override: ov,
      hooks: cone.hooks,
      skills: {},
      fuaSkills: [],
      dotSkills: [],
      memoSkill: null,
      breakHits: [],
      eidolon: num(member.eidolon, 0),
      ultResource: ch.ultResource || 'energy',
      customUltEvery: Math.max(1, Math.round(num(policy.customUltEvery, 3))),
    }
    var spMax = 0
    m.effects = m.effects.filter(function (e) {
      if (e.stat !== 'spMax') return true
      if (e.key === 'lc:23053:1') {
        ctx.elationSP = true
        return false
      }
      if (e.trigger === 'passive' || e.trigger === 'conditional' || e.trigger === 'battleStart')
        spMax += num(e.value, 0)
      return false
    })
    if (spMax) {
      ctx.battle.maxSP += spMax
    }
    ;(ch.skills || []).forEach(function (s) {
      var rs = resolveSkill(ch, member, s)
      if (!m.skills[s.slot]) m.skills[s.slot] = rs
      if (s.slot === 'talent' || s.slot === 'other') {
        var fh = rs.hits.filter(function (h) {
          return h.dmgType === 'fua' && !h.trigger
        })
        if (fh.length) m.fuaSkills.push(Object.assign({}, rs, { hits: fh, specials: [] }))
      }
      rs.hits.forEach(function (h) {
        if (h.trigger === 'onBreak') m.breakHits.push(h)
      })
    })
    if (m.ultResource === 'custom' && !(ov && ov.hooks && ov.hooks.ultReady)) {
      warnings.push(
        ch.name +
          '：终结技使用专属资源（非能量），近似为每 ' +
          m.customUltEvery +
          ' 个自身回合释放一次（可在该角色「排轴策略 → 专属资源终结技间隔」中调整）',
      )
    }
    // 忆灵：取第一个带伤害段的技能，随主角色回合出手
    if (ch.memosprite && ch.memosprite.skills) {
      for (var i = 0; i < ch.memosprite.skills.length; i++) {
        var ms = resolveSkill(ch, member, ch.memosprite.skills[i])
        if (ms.hits.length) {
          m.memoSkill = ms
          break
        }
      }
    }
    if (
      (m.skills.enhancedBasic || m.skills.enhancedSkill) &&
      !ch.enhancedByTimer &&
      !(ov && ov.hooks && ov.hooks.actions)
    ) {
      warnings.push(ch.name + '：存在强化普攻/战技，通用引擎不自动进入强化形态（需 override）')
    }
    if (m.skills.elation && !(ov && ov.hooks && ov.hooks.actions)) {
      warnings.push(ch.name + '：欢愉技由专属机制触发，通用引擎暂不释放（需 override）')
    }
    if (!m.skills.basic) warnings.push(ch.name + '：缺少普攻数据')
    ctx.members.push(m)
    if (m.charId === '1510') ctx.novaIndex = m.idx
  })
  ctx.spListeners = ctx.members.filter((m) => m.hooks.onSPChange)
  ctx.eventListeners = ctx.members.filter((m) => m.hooks.onDamageEvent)
  ctx.damageListeners = ctx.members.filter((m) => m.hooks.onDamage)
  ctx.energyListeners = ctx.members.filter((m) => m.hooks.onEnergyGain)
  if (ctx.elationSP)
    ctx.battle.maxSP += Math.min(3, ctx.members.filter((m) => m.ch.path === 'Elation').length)
  if (!ctx.members.length) throw new Error('队伍为空')
  ctx.debt = debtRules(ctx)
  // 伤害估计（无 buff、基础面板）→ 主 C 与启发式
  ctx.members.forEach(function (m) {
    m.est = {}
    ;['basic', 'skill', 'ult'].forEach(function (slot) {
      m.est[slot] = m.skills[slot] ? estimateSkill(ctx, m, m.skills[slot]) : 0
    })
    m.est.fua = m.fuaSkills.reduce(function (a, s) {
      return a + estimateSkill(ctx, m, s)
    }, 0)
    m.est.potential = Math.max(m.est.skill, m.est.basic) * 3 + m.est.ult + m.est.fua * 3
  })
  var best = 0
  ctx.members.forEach(function (m, i) {
    if (m.est.potential > ctx.members[best].est.potential) best = i
  })
  ctx.mainC = best
  ctx.members.forEach(function (m) {
    var bt = m.policy.buffTarget
    m.allyTarget = best
    if (bt != null) {
      var j = ctx.members.findIndex(function (x, k) {
        return x.charId === String(bt) || k === bt
      })
      if (j >= 0) m.allyTarget = j
    } else if (best === m.idx && ctx.members.length > 1) {
      // 自己就是主 C 时，“单体队友”取次高者
      var second = -1
      ctx.members.forEach(function (x, k) {
        if (k !== m.idx && (second < 0 || x.est.potential > ctx.members[second].est.potential)) second = k
      })
      m.allyTarget = second
    }
    // Resolve any kit-specific priority before planning the rotation. Buff
    // checks, gear triggers and the skill itself must see the same index.
    m.allyTarget = preferredAlly(ctx, m)
    const plan = supportPlan(ctx, m)
    if (plan) m.support = plan
  })
  if (ctx.battle.maxSP !== num(battle.maxSP, 5))
    warnings.push('战技点上限调整为 ' + ctx.battle.maxSP + '（队伍效果）')
  ctx.openingActor = -1
  if (opts.techniques) {
    for (const id of ['1310', '1317', '1510', '1308', '1213', '1301', '1106']) {
      ctx.openingActor = ctx.members.findIndex((m) => m.charId === id)
      if (ctx.openingActor >= 0) break
    }
    if (ctx.openingActor < 0)
      ctx.openingActor = ctx.members.findIndex((m) =>
        m.ch.skills.some((s) => s.slot === 'technique' && s.tag === 'MazeAttack'),
      )
  }
  configureGear(ctx)
  configureCones(ctx)
  if (ctx.enemyCfg.defeatAll) prepareVariants(ctx, resolveSkill)
  var dpsGain = 0
  ctx.members.forEach(function (m) {
    dpsGain = Math.max(dpsGain, m.est.skill - m.est.basic)
  })
  ctx.spValue = Math.max(dpsGain, ctx.members[best].est.basic * 0.3) * 0.9
  return ctx
}

export function resolveSkill(ch, member, s) {
  var p = skillParams(ch, member, s)
  var hits = (s.hits || []).map(function (h, k) {
    var mult = h.param != null ? num(p[h.param], 0) : num(h.multiplier, 0)
    var cnt = h.countParam != null ? num(p[h.countParam], 1) : num(h.count, 1)
    var o = {
      idx: k,
      sourceSlot: s.slot,
      scaling: h.scaling || 'atk',
      mult: mult,
      count: Math.max(0, cnt),
      target: h.target || 'single',
      element: h.element || ch.element,
      dmgType: h.dmgType || slotDmgType(s.slot),
      duration: h.duration || null,
      raw: h.raw || '',
    }
    if (h.durationParam != null && p[h.durationParam] != null)
      o.duration = num(p[h.durationParam], o.duration)
    // 复合倍率：(params[extra.param] × extra.stat 面板 + mult) × 主属性
    if (h.extra && h.extra.stat) {
      o.extraStat = h.extra.stat
      o.extraMult = h.extra.param != null ? num(p[h.extra.param], 0) : num(h.extra.mult, 0)
      // 「最多计算 X% 击破特攻」之类的上限：extra.capParam / extra.cap
      if (h.extra.capParam != null && p[h.extra.capParam] != null) o.extraCap = num(p[h.extra.capParam], null)
      else if (h.extra.cap != null) o.extraCap = num(h.extra.cap, null)
    }
    if (h.trigger) o.trigger = h.trigger
    if (h.triggerActor) o.triggerActor = h.triggerActor
    if (h.additional) o.additional = true
    if (h.asFua) o.asFua = true
    if (h.asMemo) o.asMemo = true
    if (h.hpCap) o.hpCap = h.hpCap
    if (h.targetBonus) o.targetBonus = h.targetBonus
    if (h.fixedCrit) o.fixedCrit = h.fixedCrit
    return o
  })
  var specials = (s.specials || []).map(function (x) {
    return {
      kind: x.kind || x.type,
      param: x.param,
      ratio: x.param != null ? num(p[x.param], 0) : num(x.ratio, 0),
      raw: x.raw || '',
    }
  })
  return {
    id: s.id,
    slot: s.slot,
    name: s.name,
    tag: s.tag,
    params: p,
    spCost: num(s.spCost, s.slot === 'skill' ? 1 : 0),
    spGain: num(s.spGain, s.slot === 'basic' ? 1 : 0),
    energyGain: num(s.energyGain, 0),
    toughness: s.toughness || { main: 0, aoe: 0, adjacent: 0 },
    hits: hits,
    specials: specials,
    effectDuration: maxEffectDuration(s),
  }
}
function maxEffectDuration(s) {
  var d = 0
  ;(s.effects || []).forEach(function (e) {
    if (INSTANT_STATS[e.stat]) return
    var v = typeof e.duration === 'number' ? e.duration : null
    if (v != null && v > d) d = v
  })
  return d || null
}
// 普通伤害段（不含 onAllyAttack / onBreak / onBreakRecover 等触发式段）
export function directHits(rs) {
  if (!rs._direct)
    Object.defineProperty(rs, '_direct', {
      value: rs.hits.filter(function (h) {
        return !h.trigger
      }),
      enumerable: false,
    })
  return rs._direct
}
function isAttackSkill(rs) {
  var d = directHits(rs)
  for (var k = 0; k < d.length; k++) if (d[k].mult > 0 && d[k].dmgType !== 'dot') return true
  return d.some(function (h) {
    return h.mult > 0
  })
}

function slotDmgType(slot) {
  if (slot === 'basic' || slot === 'enhancedBasic') return 'basic'
  if (slot === 'skill' || slot === 'enhancedSkill') return 'skill'
  if (slot === 'ult') return 'ult'
  if (slot === 'talent') return 'fua'
  if (slot === 'memo') return 'memo'
  if (slot === 'elation') return 'elation'
  return 'skill'
}

function estimateSkill(ctx, m, rs) {
  var st = initialState(ctx)
  var sum = 0
  directHits(rs).forEach(function (h) {
    if (h.dmgType === 'dot') sum += hitDamage(st, ctx, m.idx, h, 0).total * (h.duration || 2)
    else if (h.scaling !== 'true') sum += hitDamage(st, ctx, m.idx, h, 0).total
  })
  return sum
}

// ---------------------------------------------------------------------------
// 动态状态
// ---------------------------------------------------------------------------
export function initialState(ctx) {
  var st = {
    av: 0,
    sp: ctx.battle.startSP,
    done: false,
    dmg: 0,
    ...(ctx.echo ? { echo: { charge: 0, nextAv: ctx.battle.firstCycleAV, hits: 0, damage: 0 } } : {}),
    byType: {},
    log: null,
    steps: 0,
    units: ctx.members.map(function (m) {
      var spd = m.panel.spd
      return {
        nextAv: 10000 / spd,
        energy: m.member.startEnergy ?? m.energyMax * ctx.battle.startEnergyPct,
        turns: 0,
        inTurn: false,
        spdCur: spd,
        dmg: 0,
        buffs: [],
        counts: {},
        rot: '',
        custom: {},
        ultTurns: 0,
        pendingAdvance: 0,
      }
    }),
    enemy: spawnFormation(ctx, 0),
    custom: {},
    shared: {},
    auras: [],
    timers: [],
  }
  ctx.members.forEach(function (m, i) {
    const c = (st.custom[m.charId] = {})
    // Position-based initial conditions, before entry buffs. An input
    // of zero denotes 1 HP on the pre-combat panel, never a defeat.
    const ratio = ctx.battle.startHpPct?.[i] ?? 1
    if (m.charId === '1008' && ratio <= 0.5) c.arlanGuard = true
    if (ratio < 1) c.hpRatio = Math.max(ratio, 1 / Math.max(1, m.panel.hp))
    if (ctx.battle.startHpPct) st.units[i].custom.initialHpRatio = c.hpRatio ?? 1
  })
  if (ctx.enemyCfg.nextWave || ctx.legion || ctx.summons || ctx.escorts)
    st.field = {
      slots: ctx.foes.map((_, p) => p),
      retired: ctx.allFoes.map((_, p) =>
        p < ctx.enemyCount ? null : { waiting: true, damage: 0, breaks: 0 },
      ),
    }
  if (ctx.summons?.kind === 'zandar' && !ctx.enemyCfg.nextWave) wakeZandar(st.enemy, 0)
  BYTYPE_KEYS.forEach(function (k) {
    st.byType[k] = 0
  })
  return st
}

export function cloneState(s) {
  var c = {
    plan: s.plan,
    ...(s.field ? { field: s.field, transition: s.transition } : {}),
    rng: s.rng && deepCopy(s.rng),
    reachedAt: s.reachedAt,
    av: s.av,
    sp: s.sp,
    done: s.done,
    dmg: s.dmg,
    ...(s.echo ? { echo: { ...s.echo } } : {}),
    byType: Object.assign({}, s.byType),
    log: s.log,
    steps: s.steps,
    units: s.units.map(function (u) {
      return {
        ...u,
        buffs: u.buffs.map((b) => ({ ...b })),
        counts: { ...u.counts },
        custom: isEmpty(u.custom) ? {} : deepCopy(u.custom),
      }
    }),
    enemy: {
      ...s.enemy,
      sides: s.enemy.sides.map(copySide),
      debuffs: s.enemy.debuffs.map(function (b) {
        return Object.assign({}, b)
      }),
      dots: s.enemy.dots.map(function (d) {
        return Object.assign({}, d)
      }),
      breaks: s.enemy.breaks,
      triggers: (s.enemy.triggers || []).map(function (d) {
        return Object.assign({}, d)
      }),
    },
    custom: copyCustom(s.custom || {}),
    shared: isEmpty(s.shared || {}) ? {} : deepCopy(s.shared),
    auras: (s.auras || []).map(function (a) {
      return Object.assign({}, a, { holders: a.holders.slice() })
    }),
    timers: (s.timers || []).map((t) => ({ ...t, data: t.data && deepCopy(t.data) })),
  }
  if (s.pending) c.pending = s.pending // 选项列表只读，共享
  return c
}
function deepCopy(o) {
  return typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o))
}
function isEmpty(o) {
  for (var k in o) return false
  return true
}
function copyCustom(c) {
  var o = {}
  for (var k in c) {
    var v = c[k]
    o[k] = v && typeof v === 'object' ? (isEmpty(v) ? (Array.isArray(v) ? [] : {}) : deepCopy(v)) : v
  }
  return o
}

// Preserve unrounded hit and action totals. Derived attacks may use them as a damage base.
function finishEvent(st, ctx, e) {
  // Process damage once, after all contributors to this action, natural
  // tick or separate rider have resolved, before logging and kill credit.
  if (ctx.hasHype && e.action === 'AHA') hypeMoment(hookApi(st, ctx, 0), e)
  if (st.shared.duel) resolveDuel(hookApi(st, ctx, st.shared.duel.hero), e, refreshEnemySpeed)
  if ((ctx.hasDevour || ctx.hasLycan) && e.charId && e.hits?.length) {
    const actor = ctx.members.find((m) => m.charId === e.charId)
    if (actor) {
      const api = hookApi(st, ctx, actor.idx)
      if (ctx.hasDevour) devourHit(api, e)
      if (ctx.hasLycan) lycanHit(api, e)
    }
  }
  if (ctx.hasBrood && e.hits?.length) broodAfter(st, ctx, e)
  if (ctx.hasAllies && e.charId && e.hits?.length) alliesHit(st, ctx, e)
  if (ctx.hasOven && e.hits?.length) onOvenHit(st, ctx, e)
  if (ctx.hasGuards && e.charId && e.hits?.length) provoke(st, ctx, e)
  if (e.damage > 0 && e.hits?.length)
    for (const m of ctx.eventListeners) callHook(ctx, m.idx, 'onDamageEvent', st, { entry: e })
  if (ctx.opts.details) {
    if (scriptedSam(ctx)) samTrace(st.enemy, e)
    if (st.echo) e.stageCharge = st.echo.charge
    if (ctx.hasLayers) {
      e.warArmor = ctx.foes.map((_, p) => targetAt(st, p).armor ?? null)
      e.maxArmor = ctx.foes.map(({ cfg }, p) =>
        targetAt(st, p).titan ? titanLayers : (layers[cfg.protection] ?? null),
      )
      if (e.shattered) e.armorDelays = e.shattered.map((p) => armorDelay[ctx.foes[p].cfg.protection])
    }
    const mem = st.custom['8007'] ?? st.custom['8008']
    if (mem?.sprite) {
      e.memCharge = mem.charge
      e.memCarry = Math.max(0, round4(mem.rem))
    }
  }
  e.sp ??= st.sp
  e.toughness = round2(st.enemy.toughness / 3)
  if (st.enemy.sides.length) {
    e.targetBars = [e.toughness, ...st.enemy.sides.map((s) => round2(s.toughness / 3))]
    if (st.shared.exoMax)
      e.targetExo = [st.shared.exo || 0, ...st.enemy.sides.map((s) => s.exo)].map((n) => round2(n / 3))
  }
  if (st.shared.exoMax) e.exo = round2((st.shared.exo || 0) / 3)
  e.broken = st.enemy.broken
  e.timestamp = st.av
  e.av = round2(e.av)
  if (ctx.enemyCfg.defeatAll) {
    // Reactive heals append to the original attack after a shallow, position-remapped
    // copy may already have been placed in the log. Both views share this list.
    if (ctx.opts.details) e.heals ??= []
    e = originalPositions(st, ctx, e)
  }
  if (e.action === 'custom' && st._depth) {
    ;(st.responses ??= []).push(e)
    return
  }
  st.log = { e: e, p: st.log }
  if (!st._depth && st.responses?.length) {
    for (const response of st.responses) st.log = { e: response, p: st.log }
    st.responses = []
  }
  return e
}
export function logToArray(log) {
  var a = []
  for (var n = log; n; n = n.p) a.push(n.e)
  return a.reverse()
}

// ---------------------------------------------------------------------------
// 属性聚合
// ---------------------------------------------------------------------------
function buffBag(list) {
  var bag = {}
  for (var i = 0; i < list.length; i++) {
    var b = list[i]
    bag[b.stat] = (bag[b.stat] || 0) + b.value * b.stacks
  }
  return bag
}

// Legacy auras without a scope affect the entire group. A targeted DEF,
// RES or damage-taken effect uses the recipient's own timer and stacks.
function enemyBag(st, position) {
  return buffBag(recipientDebuffs(st, position))
}

// Conditional effects on a specific enemy apply to both damage paths,
// including the separate end-of-action Super Break conversion.
function bossVulnerability(st, ctx, p, initial = false) {
  const target = targetAt(st, p)
  return (
    shellVulnerability(st, ctx, p, initial) +
    (target.beaconFallen ? 1 : 0) +
    (target.samWindow || target.swarmWindow ? 0.5 : 0) +
    (target.zandarSwitches ?? 0) * 0.5
  )
}

// 战斗内某成员的属性（局外面板 + 身上 buff），bag 为全部原始键之和
export function combatStats(st, ctx, i, position = 0, memo = false) {
  let base = rawStats(st, ctx, i, undefined, memo)
  if (ctx.scaling?.length) {
    const additions = liveGear(st, ctx, i, base, rawStats, enemyBag(st, position), position, memo)
    if (additions) base = rawStats(st, ctx, i, additions)
  }
  if (memo) spriteOverflow(st, ctx, i, base)
  return base
}
// Only panel + active stat totals are stable between hits. Keep the
// last immutable snapshot per live unit. In-place stack refreshes and
// direct edits by hooks must be visible even at the same AV.
const previousStats = new WeakMap()
function unchanged(buffs, seen) {
  if (buffs.length !== seen.length) return false
  for (let i = 0; i < buffs.length; i++) {
    const b = buffs[i],
      old = seen[i]
    if (b.stat !== old.stat || b.value !== old.value || b.stacks !== old.stacks) return false
  }
  return true
}
function rawStats(st, ctx, i, existing, memo = false) {
  var m = ctx.members[i]
  const unit = st.units[i]
  const cache = !memo && !existing
  if (cache) {
    const last = previousStats.get(unit)
    if (last?.panel === m.panel && unchanged(unit.buffs, last.buffs)) return last.stats
  }
  var bag = existing
  if (!bag) {
    var cb = buffBag(memo ? spriteEffects(st, ctx, i) : st.units[i].buffs)
    bag = Object.assign({}, m.panel._bag)
    for (var k in cb) bag[k] = (bag[k] || 0) + cb[k]
  }
  var s = composeStats(m.panel._base, bag, m.element)
  var ov = m.panel._overrides
  for (var ok in ov) {
    if (ok === 'dmgBonus' || ok === 'elementDmg') {
      s.elementDmg = ov[ok] + (s.elementDmg - m.panelComposed.elementDmg)
      continue
    }
    if (typeof s[ok] === 'number') s[ok] = ov[ok] + (s[ok] - m.panelComposed[ok])
  }
  s.bag = bag
  if (cache) {
    Object.freeze(bag)
    Object.freeze(s.dmgBonus)
    Object.freeze(s)
    previousStats.set(unit, {
      panel: m.panel,
      buffs: unit.buffs.map(({ stat, value, stacks }) => ({ stat, value, stacks })),
      stats: s,
    })
  }
  return s
}

function refreshSpeed(st, ctx, i) {
  var u = st.units[i]
  var spd = Math.max(1, combatStats(st, ctx, i).spd)
  if (Math.abs(spd - u.spdCur) > 1e-9) {
    if (u.nextAv > st.av) u.nextAv = st.av + ((u.nextAv - st.av) * u.spdCur) / spd
    u.spdCur = spd
  }
}

// ---------------------------------------------------------------------------
// 伤害
// ---------------------------------------------------------------------------
export function targetCount(ctx, target) {
  var n = ctx.enemyCount
  if (target === 'aoe') return n
  if (target === 'adjacent') return Math.min(2, n - 1)
  return 1 // single / bounce / random（弹射总段数由 count 表示）
}

/**
 * 计算一段伤害（不修改状态）。返回 { per, total, targets }
 * refDamage：真实伤害参照（本次行动此前各段伤害之和）
 */
export function hitDamage(st, ctx, i, h, refDamage, extra) {
  const targets = h.positions?.length ?? (h.position != null ? 1 : targetCount(ctx, h.target))
  if (!targets || (!h.mult && !h.extraStat)) return { per: 0, total: 0, targets }
  var m = ctx.members[i]
  const first = h.positions?.[0] ?? h.position ?? Number(h.target === 'adjacent' && !h.spread)
  const subject = ctx.foes[first]
  const memo = h.asMemo || h.dmgType === 'memo'
  var s = combatStats(st, ctx, i, first, memo)
  var bag = s.bag
  var E = ctx.enemyCfg
  var el = h.element || m.element
  var t = h.dmgType
  const eb = enemyBag(st, first)
  const read = (key, effects = eb) => (bag[key] || 0) + (effects[key] || 0)
  const g = (key, effects = eb) => {
    let v = read(key, effects)
    if (h.asMemo && t !== 'memo' && key.endsWith('_' + t))
      v += read(key.slice(0, -t.length) + 'memo', effects)
    if (h.asFua && t !== 'fua' && key.endsWith('_' + t)) {
      v += read(key.slice(0, -t.length) + 'fua', effects)
      // Salsotto describes one bonus covering both categories.
      if (key === 'dmgBonus_ult') v -= bag.salsotto || 0
    }
    return v
  }
  const res = subject.cfg.res?.[el] ?? 0.2
  const pen = g('resPen') + g('resPen_' + el) + g('resPen_' + t) + num(E.extraResShred, 0)
  const breakStatus = h.scaling === 'breakStatus' && t !== 'break'
  const breakDamage = breakStatus || t === 'break' || h.scaling === 'break'
  const debuffs = (effects, p) => ({
    resShred:
      pen + g('resShred', effects) + g('resShred_' + el, effects) + (breakStatus ? g('resPen_break') : 0),
    vuln:
      g('vuln', effects) +
      g('vuln_' + t, effects) +
      g('vuln_' + el, effects) +
      num(E.extraVuln, 0) +
      (breakDamage && t !== 'break' ? g('vuln_break', effects) : 0) +
      (breakDamage ? g('vuln_routed_' + i, effects) : 0) +
      (ctx.foes[p].cfg.copyOf === i && t !== 'dot' && t !== 'true' ? 1 : 0) +
      bossVulnerability(st, ctx, p, h.initialBreak),
    defShred: g('defShred', effects) + num(E.extraDefShred, 0),
  })
  const { resShred, vuln, defShred } = debuffs(eb, first)
  var defIgnore = g('defIgnore') + g('defIgnore_' + t)
  if (breakStatus) defIgnore += g('defIgnore_break')
  var broken = !!E.alwaysBroken || targetAt(st, first).broken
  const reedside = (st.shared.reedside || 0) * m.panel._base.atk
  const attack = s.atk + (broken ? reedside : 0)
  var always = ctx.opts.critMode === 'always'
  var cr = Math.min(1, Math.max(0, s.critRate + g('critRate_' + t) + (eb.critRate || 0)))
  var cd = s.critDmg + g('critDmg_' + t) + (eb.critDmg || 0)
  // 持续伤害不能暴击（Fandom「Damage」：Unless an effect says otherwise, DoT damage cannot CRIT）
  var noCrit = t === 'dot' && !h.fixedCrit && !h.canCrit
  if (noCrit || (ctx.opts.critMode === 'never' && h.fixedCrit?.rate !== 1)) {
    cr = 0
    cd = 0
  }
  if (h.fixedCrit) {
    if (h.fixedCrit.rate != null) cr = Math.min(1, h.fixedCrit.rate)
    if (h.fixedCrit.dmg != null) cd = h.fixedCrit.dmg
  }
  const normalChance = cr
  const locked = (p) => st.enemy.replication && st.enemy.nemesis !== i && ctx.foes[p].cfg.minion === 'sting'
  if (locked(first)) {
    cr = 0
    always = false
  }
  var mult = h.mult
  if (h.extraStat) {
    var xv = statValue(s, h.extraStat)
    if (h.extraCap != null) xv = Math.min(xv, h.extraCap)
    mult += (h.extraMult || 0) * xv
  }
  const beforeCap = mult
  if (h.hpCap && subject.cfg.maxHp && h.scaling === 'atk')
    mult = Math.min(mult, (h.hpCap * subject.cfg.maxHp) / attack)
  if (!mult) return { per: 0, total: 0, targets: targets }
  var common = {
    critRate: always && !noCrit ? 1 : cr,
    critDmg: cd,
    alwaysCrit: always && !noCrit,
    vulnerability: [vuln],
    res: res,
    resShred: resShred,
    toughnessDR: 0.1,
    broken: broken,
    attackerLevel: m.level,
    targetLevel: subject.level,
    defShred: defShred,
    defIgnore: defIgnore,
  }
  let per
  var cnt = h.count == null ? 1 : h.count
  if (h.scaling === 'true') {
    per = (mult * (h.ref != null ? num(h.ref, 0) : refDamage || 0)) / Math.max(1, targets)
  } else if (h.scaling === 'elation') {
    var joke =
      h.joke != null
        ? num(h.joke, 0)
        : st.shared && st.shared.joke != null
          ? num(st.shared.joke, 0)
          : num(ctx.opts.teamJoke, 10)
    const amp = g('elationAmp') + g('amplification') + g('amplification_elation') + num(h.amplification, 0)
    scal = elationBase(m.level)
    db = (1 + s.elation) * jokeRegion(joke) * (1 + amp) - 1
    per =
      elationHit(
        Object.assign({}, common, {
          multiplier: mult,
          elationDegree: s.elation,
          joke: joke,
          amplification: [amp],
        }),
      ).damage * cnt
  } else if (h.scaling === 'breakStatus') {
    scal = h.base
    cr = cd = 0
    always = false
    db = (1 + h.breakEffect) * (1 + g('dmgBonus_break')) - 1
    per =
      normalHit({
        ...common,
        critDmg: 0,
        critRate: 0,
        alwaysCrit: false,
        scalingValue: scal,
        multiplier: mult,
        dmgBonus: db,
      }).damage * cnt
  } else if (h.scaling === 'break') {
    per =
      mult *
      (1 + g('dmgBonus_break')) *
      breakHit({
        element: el,
        maxToughness: subject.toughness,
        breakEffect: s.breakEffect,
        vulnerability: [vuln],
        res: res,
        resShred: resShred,
        attackerLevel: m.level,
        targetLevel: subject.level,
        defShred: defShred,
        defIgnore: defIgnore,
        broken: broken,
      }).damage *
      cnt
  } else {
    var scal = h.scaling === 'hp' ? s.hp : h.scaling === 'def' ? s.def : attack
    var renewal =
      ctx.hasCorrosion &&
      t !== 'dot' &&
      !h.additional &&
      (memo ? st.custom[m.charId]?.sprite : st.custom[m.charId])?.renewal
    var db =
      (renewal || 0) +
      (st.shared.duel ? duelBonus(st, i, memo, st.custom[m.charId]?.sprite) : 0) +
      (h.targetBonus || 0) +
      (ctx.echo && t === 'basic' ? 0.5 : 0) +
      g('dmgBonus') +
      g('dmgBonus_' + el) +
      g('dmgBonus_' + t) +
      (h.additional ? g('dmgBonus_additional') : 0)
    if (el === m.element) db += s.elementDmg - (bag.dmgBonus || 0) - (bag['dmgBonus_' + el] || 0)
    per =
      normalHit(Object.assign({}, common, { scalingValue: scal, multiplier: mult, dmgBonus: db })).damage *
      cnt
  }
  const against = m.hooks.bonusAgainst && scal != null && !['elation', 'breakStatus'].includes(h.scaling)
  const targetedFinal = m.hooks.finalAgainst && scal != null && ctx.hasEnemyHP
  const unit = (against || targetedFinal) && hookApi(st, ctx, i)
  const firstFinal = targetedFinal ? m.hooks.finalAgainst(unit, h, first) : 1
  const duel = st.shared.duel && h.scaling !== 'true' ? challengerFactor(st, i, first) : 1
  const armor = ctx.hasArmor && h.scaling !== 'true' ? armorMultiplier(st, ctx, first, h) : 1
  const final =
    (ctx.hasBeacon && h.scaling !== 'true' ? beaconFactor(st, ctx) : 1) *
    duel *
    armor *
    firstFinal *
    (extra?.finalMultiplier ?? 1) *
    (h.finalMultiplier ?? 1) *
    (1 + read('finalBonus_' + t)) *
    (h.asMemo && t !== 'memo' ? 1 + read('finalBonus_memo') : 1)
  per *= final
  // Expose the actual per-component multipliers for the result inspector.
  var factors
  if (scal != null)
    factors = {
      base: scal * mult,
      bonus: 1 + db,
      crit: critRegion(cr, cd, always && !noCrit),
      def: defenseRegion(m.level, subject.level, defShred, defIgnore),
      res: resistanceRegion(res, resShred),
      vulnerability: 1 + vuln,
      toughness: broken ? 1 : 0.9,
      rolls: cnt * targets,
      chance: cr,
      ...(locked(first) ? { critLocked: true } : {}),
      critDmg: cd,
      final,
    }
  const weights = extra?.weights ?? (h.shares && perTargetWeights(h.shares, targets))
  const mixed =
    (ctx.mixedEnemies ||
      ctx.hasArmor ||
      st.shared.duel ||
      st.shared.localModifiers ||
      m.targetGear ||
      reedside ||
      targetedFinal) &&
    ctx.enemyCount > 1 &&
    h.position == null &&
    h.scaling !== 'true' &&
    (targets > 1 || h.target === 'random' || h.target === 'bounce' || h.spread)
  const ratios =
    mixed &&
    ((p) => {
      if (p === first) return null
      const effects = enemyBag(st, p)
      const victim = ctx.foes[p]
      const other = debuffs(effects, p)
      const otherStats = m.targetGear ? combatStats(st, ctx, i, p, memo) : s
      const delta = (key) => (otherStats.bag[key] || 0) - (bag[key] || 0)
      const otherIgnore =
        defIgnore +
        delta('defIgnore') +
        delta('defIgnore_' + t) +
        (breakStatus ? delta('defIgnore_break') : 0)
      let baseRatio = h.scaling === 'break' ? (60 + victim.toughness) / (60 + subject.toughness) : 1
      if (
        factors &&
        !['elation', 'breakStatus', 'hp', 'def'].includes(h.scaling) &&
        (reedside || otherStats.atk !== s.atk || h.hpCap)
      ) {
        const otherAttack = otherStats.atk + (E.alwaysBroken || targetAt(st, p).broken ? reedside : 0)
        const otherBase = otherAttack * beforeCap
        baseRatio =
          (h.hpCap && victim.cfg.maxHp && h.scaling === 'atk'
            ? Math.min(otherBase, h.hpCap * victim.cfg.maxHp)
            : otherBase) / factors.base
      }
      const bonus =
        h.scaling === 'breakStatus' || h.scaling === 'elation' || !factors
          ? 0
          : (effects.dmgBonus || 0) - (eb.dmgBonus || 0) + delta('dmgBonus') + delta('dmgBonus_' + t)
      const variable = !noCrit && ctx.opts.critMode !== 'never' && h.scaling !== 'breakStatus'
      const chance =
        variable && h.fixedCrit?.rate == null
          ? Math.min(
              1,
              Math.max(0, otherStats.critRate + g('critRate_' + t, effects) + (effects.critRate || 0)),
            )
          : normalChance
      const critDmg =
        noCrit ||
        (ctx.opts.critMode === 'never' && h.fixedCrit?.rate !== 1) ||
        h.fixedCrit?.dmg != null ||
        h.scaling === 'breakStatus'
          ? 0
          : (effects.critDmg || 0) -
            (eb.critDmg || 0) +
            g('critDmg_' + t, effects) -
            g('critDmg_' + t) +
            otherStats.critDmg -
            s.critDmg
      return {
        baseRatio,
        final:
          (st.shared.duel ? challengerFactor(st, i, p) / duel : 1) *
          (ctx.hasArmor ? armorMultiplier(st, ctx, p, h) / armor : 1) *
          (targetedFinal ? m.hooks.finalAgainst(unit, h, p) / firstFinal : 1),
        chance: locked(p) ? 0 : chance,
        critLocked: locked(p),
        bonus,
        critDmg,
        def:
          defenseRegion(m.level, victim.level, other.defShred, otherIgnore) /
          (factors?.def ?? defenseRegion(m.level, subject.level, defShred, defIgnore)),
        res:
          resistanceRegion(victim.cfg.res?.[el] ?? 0.2, other.resShred) /
          (factors?.res ?? resistanceRegion(res, resShred)),
        vuln: (1 + other.vuln) / (1 + vuln),
      }
    })
  return distributeHit(
    st,
    ctx,
    h,
    { per, total: per * targets, targets, factors, ...(renewal ? { renewal } : {}) },
    weights,
    against ? (p) => m.hooks.bonusAgainst(unit, h, p) : null,
    ratios,
  )
}

// 战斗属性对象中取某统计键（scaleStat / hit.extra.stat）
export function statValue(s, k) {
  if (k === 'dmgBonus') return s.elementDmg || 0
  if (typeof s[k] === 'number') return s[k]
  return (s.bag && s.bag[k]) || 0
}

function addDamage(st, ctx, i, type, dmg, hit, result) {
  if (!(dmg > 0)) return
  st.dmg += dmg
  const mainShare = creditTargets(st, dmg, hit, result)
  const effective = ctx.enemyCfg.reinforcements || ctx.debt ? creditDefeats(st, ctx, i, type) : undefined
  if (st.reachedAt == null && ctx.battle.targetDamage && st.dmg >= ctx.battle.targetDamage)
    st.reachedAt = st.av
  st.units[i].dmg += dmg
  var k = type
  var cone = ctx.members[i].member.lightcone
  if (
    (type === 'break' || type === 'superBreak') &&
    cone?.id === '23025' &&
    ctx.members[i].ch.path === 'Warrior'
  ) {
    var params = ctx.data.lightcones[cone.id].params[cone.superimposition - 1]
    // https://www.prydwen.gg/star-rail/light-cones/whereabouts-should-dreams-rest/
    // Routed slows each recipient but increases only this wearer's Break DMG.
    const positions = result?.positions ?? [result?.position ?? hit?.position ?? 0]
    for (const [j, position] of positions.entries()) {
      if (result?.portions && result.portions[j] <= 0) continue
      const recipient = targetAt(st, position)
      const other = recipient.debuffs.find((b) => b.key === 'whereabouts')
      if (other && other.src !== i) continue
      applyEffect(st, ctx, i, {
        key: 'whereabouts',
        stat: 'vuln_routed_' + i,
        value: params[1],
        position,
        target: 'enemy',
        duration: params[3],
      })
      const applied = recipient.debuffs.find((b) => b.key === 'whereabouts')
      applied.slow = params[2]
      refreshEnemySpeed(st, ctx, position)
    }
  }
  if (st.byType[k] == null) st.byType[k] = 0
  st.byType[k] += dmg
  if (!ctx.damageListeners.length || st._damageDepth >= 2) return
  st._damageDepth = (st._damageDepth || 0) + 1
  for (const listener of ctx.damageListeners)
    callHook(ctx, listener.idx, 'onDamage', st, {
      actor: i,
      type,
      damage: dmg,
      hit,
      impact: result,
      mainShare,
      ...effective,
    })
  st._damageDepth--
}

// ---------------------------------------------------------------------------
// buff
// ---------------------------------------------------------------------------
function resolveTargets(ctx, i, target) {
  var m = ctx.members[i]
  var n = ctx.members.length
  if (typeof target === 'number') return target >= 0 && target < n ? [target] : []
  if (Array.isArray(target)) return target
  var all = []
  for (var k = 0; k < n; k++) all.push(k)
  switch (target) {
    case 'team':
      return all
    case 'allies':
      return all.filter(function (k) {
        return k !== i
      })
    case 'ally':
      return [m.allyTarget >= 0 ? m.allyTarget : i]
    case 'enemy':
    case 'enemies':
      return ['enemy']
    default:
      return [i]
  }
}

// 转化类效果的实际数值：施放者当前 scaleStat × value + flatAdd，封顶 cap
function effectValue(st, ctx, i, e) {
  if (!e.scaleStat) return e.value
  var v = statValue(combatStats(st, ctx, i), e.scaleStat) * (e.value || 0) + (e.flatAdd || 0)
  if (e.cap != null && isFinite(e.cap)) v = Math.min(v, e.cap)
  return v
}

function markDebuff(st, ctx, i) {
  st.debuffApplied = true
  st.debuffOwners = (st.debuffOwners ?? 0) | (1 << i)
  if (ctx.members[i].pioneer)
    applyEffect(st, ctx, i, { key: 'pioneer', stat: 'critRate', value: 0.04, duration: 1, target: 'self' })
}
export function applyEffect(st, ctx, i, e, mode) {
  if (e.scaleStat) {
    var v0 = effectValue(st, ctx, i, e)
    e = Object.assign({}, e, {
      value: v0,
      scaleStat: null,
      label: e.label + ' → ' + (Math.abs(v0) >= 2 ? Math.round(v0) : Math.round(v0 * 1000) / 10 + '%'),
    })
  }
  if (e.stat === 'spFlat') {
    changeSP(st, ctx, i, e.value || 0)
    return
  } // 战技点为全队共享，只加一次
  var holders = resolveTargets(ctx, i, e.target)
  var full = mode === 'ideal' // 理想化：条件/常驻效果直接满层、常驻
  for (var h = 0; h < holders.length; h++) {
    var hd = holders[h]
    if (INSTANT_STATS[e.stat]) {
      applyInstant(st, ctx, i, hd, e)
      continue
    }
    var list, turnNo, inTurn
    if (hd === 'enemy') {
      markDebuff(st, ctx, i)
      const recipient = targetAt(st, e.position)
      list = recipient.debuffs
      turnNo = recipient.turns
      inTurn = !!recipient.inTurn
    } else {
      list = st.units[hd].buffs
      turnNo = st.units[hd].turns
      inTurn = st.units[hd].inTurn
    }
    var found = null
    for (var j = 0; j < list.length; j++)
      if (list[j].key === e.key) {
        found = list[j]
        break
      }
    var dur = e.duration == null || full ? null : e.duration
    if (found) {
      found.stacks = Math.min(e.maxStacks || 1, found.stacks + 1)
      found.value = e.value
      if (dur == null) found.remaining = null
      else if (found.remaining != null) found.remaining = Math.max(found.remaining, dur)
      found.appliedIn = inTurn ? turnNo : -1
      if (e.tickOnCaster && dur != null) found.tickOwner = i
    } else {
      var nb = {
        key: e.key,
        stat: e.stat,
        value: e.value,
        stacks: full ? e.maxStacks || 1 : 1,
        maxStacks: e.maxStacks || 1,
        remaining: dur,
        appliedIn: inTurn ? turnNo : -1,
        src: i,
        group: e.group,
        label: e.label || e.key,
      }
      if (e.tickOnCaster && dur != null) nb.tickOwner = i // 在施放者回合开始时递减（见 tickCasterBuffs）
      if (e.untilRecovery) nb.untilRecovery = true
      if (e.persist) nb.persist = true
      // Even a non-damage effect (Slow, Imprisonment, weakness implant)
      // can activate equipment on only one target.
      if (
        hd === 'enemy' &&
        (ctx.enemyCount > 1 || ctx.enemyCfg.nextWave || ctx.legion || ctx.summons || ctx.escorts) &&
        (e.position != null || e.scope)
      ) {
        nb.local = true
        st.shared.localModifiers = true
      }
      list.push(nb)
    }
    if (hd !== 'enemy' && ctx.members[hd].ch.memory)
      applySpriteEffect(
        st.custom[ctx.members[hd].charId]?.sprite,
        e,
        found ?? nb,
        dur,
        automatic(ctx.enemyCfg),
      )
    if (e.stat === 'taunt' && ctx.usesAggro) {
      st.shared.tauntOrder = (st.shared.tauntOrder ?? 0) + 1
      const current = found ?? nb
      current.order = st.shared.tauntOrder
      current.src = i
    }
    if (hd !== 'enemy' && (e.stat === 'shield' || e.key === 'avent:wager')) {
      const pool = st.custom[ctx.members[hd].charId]
      if (pool?.cocoon) delete pool.cocoon
      for (const owner of ctx.members) {
        if (owner.hooks.onShielded)
          owner.hooks.onShielded(hookApi(st, ctx, owner.idx), { source: i, target: hd })
      }
    }
    if (hd === 'enemy' && e.stat === 'defShred' && e.value > 0 && ctx.members[i].smith)
      smithShred(hookApi(st, ctx, i))
    if (hd === 'enemy' && !e.position && e.stat?.startsWith('weak_')) {
      for (const owner of ctx.members) {
        if (owner.hooks.onWeakness)
          owner.hooks.onWeakness(hookApi(st, ctx, owner.idx), { source: i, stat: e.stat, scope: e.scope })
      }
    }
    if (hd === 'enemy' && e.stat === 'slow') refreshEnemySpeed(st, ctx, e.position)
    if (hd !== 'enemy' && (e.stat === 'spd' || e.stat === 'spdPct')) refreshSpeed(st, ctx, hd)
  }
}

function changeSP(st, ctx, actor, delta, credit = 0) {
  const previousSP = st.sp
  // Squama pay part of this cost directly. They count as spending for
  // listeners, but never enter the team's available SP or trigger recovery.
  st.sp = clamp(previousSP + delta + credit, 0, ctx.battle.maxSP)
  const amount = st.sp - previousSP - credit
  if (delta > 0 && actor != null) callHook(ctx, actor, 'onSPRecovery', st, { amount: delta })
  if (amount < 0 && ctx.members[actor].planar === '324') spentRelics(hookApi(st, ctx, actor), -amount)
  if (!amount || !ctx.spListeners.length || st._spDepth >= 3) return
  st._spDepth = (st._spDepth || 0) + 1
  for (const observer of ctx.spListeners)
    callHook(ctx, observer.idx, 'onSPChange', st, { actor, amount, previousSP })
  st._spDepth--
}
// Some effects listen to generated Energy, others (Mem) only count the
// portion that fitted into the gauge. Snapshot both before nested events.
function gainEnergy(st, ctx, actor, amount) {
  const u = st.units[actor]
  const m = ctx.members[actor]
  const previousEnergy = u.energy
  u.energy = clamp(u.energy + amount, 0, m.energyMax)
  const creditedEnergy = u.energy - previousEnergy
  if (amount <= 0 || !ctx.energyListeners.length || specialResources.has(m.charId) || st._energyDepth >= 3)
    return creditedEnergy
  st._energyDepth = (st._energyDepth || 0) + 1
  for (const observer of ctx.energyListeners)
    callHook(ctx, observer.idx, 'onEnergyGain', st, { actor, amount, previousEnergy, creditedEnergy })
  st._energyDepth--
  return creditedEnergy
}

function regenerated(st, ctx, actor, base, memo = false) {
  return base * (1 + (combatStats(st, ctx, actor, 0, memo).energyRegen || 0))
}

// Only the direct recipient earns attack energy, even if a shield absorbed
// the entire packet. Capture the amount that fit before listeners, counters
// and personal talents can change the gauge again.
function attackEnergy(st, ctx, seat, base) {
  const actor = ownerOf(seat)
  const special = specialResources.has(ctx.members[actor].charId)
  const generated = !base || special ? 0 : regenerated(st, ctx, actor, base, isSpirit(seat))
  const credited = generated ? gainEnergy(st, ctx, actor, generated) : 0
  const overflow = Math.max(0, generated - credited)
  const total = (st.units[actor].custom.enemyEnergy ??= {
    attacks: 0,
    base: 0,
    generated: 0,
    credited: 0,
    overflow: 0,
  })
  total.attacks++
  total.base += base
  total.generated += generated
  total.credited += credited
  total.overflow += overflow
  if (isSpirit(seat)) total.sprite = (total.sprite ?? 0) + credited
  return { base, generated, credited, overflow, ...(special ? { special: true } : {}) }
}
function applyInstant(st, ctx, i, hd, e) {
  var v = e.value || 0
  if (e.stat === 'spFlat') {
    changeSP(st, ctx, i, v)
    return
  }
  if (hd === 'enemy') {
    if (e.stat === 'actionAdvance') st.enemy.nextAv += (Math.abs(v) * 10000) / st.enemy.spdCur // 对敌人 = 行动延后
    return
  }
  var u = st.units[hd]
  // 回复能量受持有者能量恢复效率影响（fixedEnergy「固定恢复」除外）
  if (specialResources.has(ctx.members[hd].charId) && (e.stat === 'energyFlat' || e.stat === 'energyPct')) {
    if (i !== hd && v > 0) callHook(ctx, hd, 'onEnergyProvided', st, { source: i, target: hd })
    return
  }
  if (e.stat === 'energyFlat') gainEnergy(st, ctx, hd, e.fixedEnergy ? v : regenerated(st, ctx, hd, v))
  else if (e.stat === 'energyPct') gainEnergy(st, ctx, hd, v * ctx.members[hd].energyMax)
  else if (e.stat === 'actionAdvance') {
    if (i !== hd && st.units[i].buffs.some((b) => b.key === 'summer:guest')) return
    if (u.inTurn) {
      u.pendingAdvance = (u.pendingAdvance || 0) + v
      return
    } // 回合内：在回合结束时结算
    u.nextAv = Math.max(st.av, u.nextAv - (v * 10000) / u.spdCur)
  }
}

// 触发：kind = 'battleStart' | 'cast'（slot, skillId）| 'fua'
function fireTriggers(st, ctx, i, kind, slot, skillId, hasHits, isFua) {
  if (kind === 'fua' || isFua) {
    st.shared.duran = Math.min(5, (st.shared.duran || 0) + 1)
    if (ctx.members[i].cavern === '115') resetDuke(hookApi(st, ctx, i))
  }
  var m = ctx.members[i]
  if (
    m.navigator &&
    (kind === 'battleStart' || (kind === 'cast' && (slot === 'skill' || slot === 'enhancedSkill')))
  )
    navigatorCharge(hookApi(st, ctx, i), 1)
  for (var k = 0; k < m.effects.length; k++) {
    var e = m.effects[k]
    if (
      e.sourceSlot === 'technique' &&
      (!ctx.opts.techniques ||
        (i !== ctx.openingActor && m.ch.skills.some((s) => s.slot === 'technique' && s.tag === 'MazeAttack')))
    )
      continue
    var tr = e.trigger
    var ok = false
    if (kind === 'allyAttack') {
      ok = tr === 'onAllyAttack'
    } else if (tr === 'onAllyAttack') {
      ok = false
    } else if (kind === 'battleStart') {
      ok =
        tr === 'passive' ||
        tr === 'battleStart' ||
        tr === 'conditional' ||
        (e.sourceKind === 'skill' && e.sourceSlot === 'technique')
    } else if (e.sourceKind === 'skill' && SKILL_SPECIFIC_SLOTS[e.sourceSlot]) {
      // 技能自带效果：仅在施放该技能时生效
      ok =
        kind === 'cast' &&
        e.skillId === skillId &&
        tr !== 'passive' &&
        tr !== 'battleStart' &&
        tr !== 'conditional'
    } else if (kind === 'fua') {
      ok = tr === 'onFua' || (tr === 'onAttack' && hasHits)
    } else if (kind === 'cast') {
      if (e.sourceKind === 'skill' && e.sourceSlot === 'technique') ok = false
      else
        ok =
          (tr === 'onFua' && isFua) ||
          (tr === 'onCast' && slot !== 'memo') ||
          tr === TRIGGER_OF_SLOT[slot] ||
          (tr === 'onAttack' && hasHits)
    }
    if (ok && e.key === 'relic:308:set2:1' && combatStats(st, ctx, i).spd < 120) continue
    if (ok && e.key === 'lc:23019:2' && combatStats(st, ctx, i).breakEffect < 1.5) continue
    if (ok)
      applyEffect(
        st,
        ctx,
        i,
        e,
        kind === 'battleStart' && (tr === 'conditional' || tr === 'passive') ? 'ideal' : null,
      )
  }
}

// 回合结束：持有者身上的 buff 递减（本回合内施加的不递减）
function tickBuffs(list, turnNo) {
  var out = []
  var changed = false
  for (var j = 0; j < list.length; j++) {
    var b = list[j]
    if (b.remaining != null && b.tickOwner == null && b.appliedIn !== turnNo) {
      b.remaining -= 1
    }
    if (b.remaining != null && b.remaining <= 0) {
      changed = true
      continue
    }
    out.push(b)
  }
  return { list: out, changed: changed }
}

// 施放者回合开始：由其施加、tickOwner = i 的 buff/减益（「<施放者>每回合开始时持续回合数减1」）递减
function tickCasterBuffs(st, ctx, i) {
  var dec = function (list) {
    var out = [],
      changed = false
    for (var j = 0; j < list.length; j++) {
      var b = list[j]
      if (b.tickOwner === i && b.remaining != null) {
        b.remaining -= 1
        if (b.remaining <= 0) {
          changed = true
          continue
        }
      }
      out.push(b)
    }
    return { list: out, changed: changed }
  }
  for (var k = 0; k < st.units.length; k++) {
    var r = dec(st.units[k].buffs)
    st.units[k].buffs = r.list
    const sprite = st.custom[ctx.members[k].charId]?.sprite
    if (sprite?.buffs) sprite.buffs = dec(sprite.buffs).list
    if (r.changed) refreshSpeed(st, ctx, k)
  }
  for (let p = 0; p < ctx.enemyCount; p++) {
    const target = targetAt(st, p)
    if (!target.debuffs.length) continue
    const enemy = dec(target.debuffs)
    target.debuffs = enemy.list
    if (enemy.changed) refreshEnemySpeed(st, ctx, p)
  }
}

// ---------------------------------------------------------------------------
// 行动
// ---------------------------------------------------------------------------
// override API（详见 engine2/OVERRIDE_API.md）
function holderList(st, ctx, i, target) {
  if (target === 'enemy' || target === 'enemies') return [{ list: st.enemy.debuffs }]
  return resolveTargets(ctx, i, target == null ? 'self' : target).map(function (k) {
    return k === 'enemy' ? { list: st.enemy.debuffs } : { list: st.units[k].buffs, idx: k }
  })
}
function unitIndex(i, j) {
  return j == null ? i : j
}

export function hookApi(st, ctx, i) {
  if (ctx.enemyCfg.defeatAll) ctx = combatView(st, ctx)
  var m = ctx.members[i]
  if (!st.custom[m.charId]) st.custom[m.charId] = {}
  if (!st.shared) st.shared = {}
  var api = {
    state: st,
    ctx: ctx,
    index: i,
    member: m,
    unit: st.units[i],
    eidolon: m.eidolon,
    teamSize: ctx.members.length,
    custom: st.custom[m.charId],
    shared: st.shared,
    cleared: () => cleared(st, ctx),
    forUnit: (j) => hookApi(st, ctx, j),
    stats: function (j, memo = false, position = 0) {
      return combatStats(st, ctx, unitIndex(i, j), position, memo)
    },
    features: {
      hitJoke: true,
      hitRef: true,
      hitFinalMultiplier: true,
      hitAmplification: true,
      timers: true,
      onAnyAction: true,
      actions: true,
      specials: true,
      triggers: true,
    },
    skill: function (slot) {
      return ctx.members[i].skills[slot] || null
    },
    skillOf: function (slot) {
      return ctx.members[i].skills[slot] || null
    },
    // 独立计时单位（如阿哈时刻）：按 spd 在时间轴上行动，到点调用添加者的 hooks.onTimer(api)（api.timer = 该计时器）
    addTimer: function (t) {
      st.timers = (st.timers || []).filter(function (x) {
        return x.id !== t.id
      })
      var spd = Math.max(1, num(t.spd, 100) + (st.shared.duel ? duelTimerBonus(api, t.id) : 0))
      st.timers.push({
        id: String(t.id),
        owner: i,
        spd: spd,
        name: t.name || String(t.id),
        nextAv: t.av != null ? num(t.av, st.av) : st.av + 10000 / spd,
        data: t.data || null,
      })
    },
    advanceTimer: function (id, pct) {
      ;(st.timers || []).forEach(function (x) {
        if (x.id === id) x.nextAv = Math.max(st.av, x.nextAv - (pct * 10000) / x.spd)
      })
    },
    setTimerSpd: function (id, spd) {
      if (st.shared.duel) spd += duelTimerBonus(api, id)
      ;(st.timers || []).forEach(function (x) {
        if (x.id === id) {
          var rem = x.nextAv - st.av
          x.nextAv = st.av + (rem * x.spd) / Math.max(1, spd)
          x.spd = Math.max(1, spd)
        }
      })
    },
    removeTimer: function (id) {
      st.timers = (st.timers || []).filter(function (x) {
        return x.id !== id
      })
    },
    getTimer: function (id) {
      var x = (st.timers || []).find(function (y) {
        return y.id === id
      })
      return x ? Object.assign({}, x) : null
    },
    hitsOf: function (slot) {
      var rs = m.skills[slot]
      return rs
        ? rs.hits.map(function (h) {
            return Object.assign({}, h)
          })
        : []
    },
    sp: function () {
      return st.sp
    },
    av: function () {
      return st.av
    },
    enemy: function (position = 0) {
      return targetAt(st, position)
    },
    markDebuff: () => markDebuff(st, ctx, i),
    // One call per successfully applied or refreshed status. Unlike the
    // action-level flag, this records the victim and the actual source.
    inflicted(position, key) {
      m.hooks.onInflict?.(api, { position, key })
    },
    findMember: function (charId) {
      return ctx.members.findIndex(function (x) {
        return x.charId === String(charId)
      })
    },
    addShared: function (k, v) {
      st.shared[k] = num(st.shared[k], 0) + num(v, 0)
      return st.shared[k]
    },
    // 行动 / 伤害
    cast: function (slotOrSkill, opts) {
      var rs = typeof slotOrSkill === 'string' ? ctx.members[i].skills[slotOrSkill] : slotOrSkill
      if (!rs) return null
      opts = opts || {}
      return castSkill(st, ctx, i, rs, opts.code || ACTION_SLOTS[rs.slot] || rs.slot, opts)
    },
    deal: function (hit, note, entry) {
      return dealOne(st, ctx, i, hit, note, entry)
    },
    dealAs: function (j, hit, note, entry) {
      return dealOne(st, ctx, j, hit, note, entry)
    },
    detonateDots: function (ratio, filter, entry) {
      return detonateDots(st, ctx, i, ratio, filter, entry)
    },
    // buff
    addBuff: function (e, target) {
      var t = target != null ? target : e.target || 'self'
      applyEffect(
        st,
        ctx,
        i,
        Object.assign(
          {
            key: m.charId + ':custom:' + (e.stat || 'x'),
            maxStacks: 1,
            duration: null,
            label: e.key || e.stat,
          },
          e,
          { target: t },
        ),
      )
      // A multi-property status has one primary modifier. Other
      // properties share its group, without triggering another roll.
      if (m.hooks.onInflict && (t === 'enemy' || t === 'enemies') && (!e.group || e.group === e.key)) {
        if (e.position != null || e.scope) api.inflicted(e.position ?? 0, e.key)
        else for (let p = 0; p < ctx.enemyCount; p++) api.inflicted(p, e.key)
      }
    },
    addDebuff: function (e, position) {
      // Replicate only explicitly targeted effects. Each copy runs on
      // the appropriate clock. The implant event fires once per cast/type.
      if (position != null) return api.addBuff({ ...e, position }, 'enemy')
      api.addBuff(e, 'enemy')
      const n = e.scope === 'aoe' ? ctx.enemyCount : e.scope === 'blast' ? Math.min(3, ctx.enemyCount) : 1
      for (let p = 1; p < n; p++) api.addBuff({ ...e, position: p }, 'enemy')
    },
    removeBuff: function (key, target, position) {
      const holders =
        target === 'enemy' || target === 'enemies'
          ? (position != null ? [targetAt(st, position)] : [st.enemy, ...st.enemy.sides]).map((e) => ({
              list: e.debuffs,
              position: e.position ?? 0,
            }))
          : holderList(st, ctx, i, target)
      holders.forEach(function (h) {
        var j = h.list.findIndex(function (b) {
          return b.key === key
        })
        if (j >= 0) {
          h.list.splice(j, 1)
          if (h.position != null) refreshEnemySpeed(st, ctx, h.position)
        }
        if (h.idx != null) {
          removeSpriteEffect(st.custom[ctx.members[h.idx].charId]?.sprite, key)
          refreshSpeed(st, ctx, h.idx)
        }
      })
    },
    getBuff: function (key, target) {
      var hl = holderList(st, ctx, i, target)
      for (var k = 0; k < hl.length; k++) {
        var b = hl[k].list.find(function (x) {
          return x.key === key
        })
        if (b) return { stacks: b.stacks, remaining: b.remaining, value: b.value }
      }
      return null
    },
    setStacks: function (key, n, target) {
      holderList(st, ctx, i, target).forEach(function (h) {
        var b = h.list.find(function (x) {
          return x.key === key
        })
        if (b) b.stacks = Math.max(0, Math.min(b.maxStacks || n, n))
        if (h.idx != null) refreshSpeed(st, ctx, h.idx)
      })
    },
    // 资源 / 时间轴
    gainEnergy: function (v, j, o) {
      var k = unitIndex(i, j)
      if (specialResources.has(ctx.members[k].charId) && i !== k) {
        if (v > 0) callHook(ctx, k, 'onEnergyProvided', st, { source: i, target: k })
        return
      }
      var mul = o && o.regen ? 1 + combatStats(st, ctx, k).energyRegen : 1
      gainEnergy(st, ctx, k, v * mul)
    },
    setEnergy: function (v, j) {
      var k = unitIndex(i, j)
      st.units[k].energy = clamp(num(v, 0), 0, ctx.members[k].energyMax)
    },
    gainSP: function (v) {
      changeSP(st, ctx, i, v)
    },
    advance: function (pct, j, position = 0) {
      if (j === 'enemy') {
        if (position === 'all') {
          for (let p = 0; p < ctx.enemyCount; p++) delay(targetAt(st, p), pct)
        } else delay(targetAt(st, position), pct)
        return
      }
      applyInstant(st, ctx, i, unitIndex(i, j), { stat: 'actionAdvance', value: pct })
    },
    extraTurn: function (j) {
      st.units[unitIndex(i, j)].custom.extraTurn = true
    },
    castUlt: function (j) {
      var k = unitIndex(i, j)
      if (ultReady(st, ctx, k)) {
        castUlt(st, ctx, k)
        return true
      }
      return false
    },
    ultReady: function (j) {
      return ultReady(st, ctx, unitIndex(i, j))
    },
    log: function (e) {
      finishEvent(
        st,
        ctx,
        Object.assign(
          { av: round2(st.av), actor: m.name, charId: m.charId, damage: 0, hits: [], buffs: [] },
          e,
        ),
      )
    },
  }
  return api
}
function normHit(ctx, i, h) {
  var m = ctx.members[i]
  var o = Object.assign(
    { scaling: 'atk', mult: 0, count: 1, target: 'single', element: m.element, dmgType: 'skill' },
    h,
  )
  if (o.mult == null && o.multiplier != null) o.mult = o.multiplier
  if (o.extra && o.extra.stat && o.extraStat == null) {
    o.extraStat = o.extra.stat
    o.extraMult = num(o.extra.mult, 0)
    if (o.extra.cap != null) o.extraCap = num(o.extra.cap, null)
  }
  delete o.trigger
  return o
}
function dealOne(st, ctx, i, hit, note, entry) {
  if (cleared(st, ctx)) return 0
  var own = !entry
  var m = ctx.members[i]
  if (own)
    entry = {
      av: round2(st.av),
      actor: m.name,
      charId: m.charId,
      action: 'custom',
      skillName: note || '附加伤害',
      damage: 0,
      sp: st.sp,
      energy: 0,
      hits: [],
      buffs: [],
    }
  var h = normHit(ctx, i, hit)
  h._instant = true
  var d = dealHits(st, ctx, i, [h], entry, note).total
  if (own) {
    entry.energy = round1(st.units[i].energy)
    finishEvent(st, ctx, entry)
  }
  return d
}
// 引爆：敌人身上 DoT 立即结算 ratio 倍（计入各 DoT 施放者）
function detonateDots(st, ctx, i, ratio, filter, entry) {
  if (cleared(st, ctx)) return 0
  var sum = 0
  st.enemy.dots.forEach(function (d) {
    if (filter && !filter(d)) return
    var om = ctx.members[d.owner]
    var rs = om.skills[d.skillSlot]
    var h = d.hit || (rs && rs.hits[d.hitIdx])
    if (!h) return
    var hh = Object.assign({}, h, {
      mult: h.mult * ratio,
      hpCap: h.hpCap && h.hpCap * ratio,
      dmgType: 'dot',
      _instant: true,
    })
    var e2 = d.owner === i ? entry : null
    var r = dealHits(st, ctx, d.owner, [hh], e2, '引爆 ' + d.name + ' ×' + round4(ratio))
    if (!e2 && entry) {
      entry.damage = (entry.damage || 0) + r.total
      entry.hits = (entry.hits || []).concat(
        r.hits.map(function (x) {
          return Object.assign({}, x, { note: om.name + '·' + x.note })
        }),
      )
    }
    sum += r.total
  })
  return sum
}
const retainedInTerritory = new Set(['1412', '1414', '1415', '1202', '8007', '8008'])
const allyReactions = new Set([
  'onAnyActionStart',
  'onAnyAction',
  'onDebuffsResolved',
  'onActionResolved',
  'onAttackResolved',
  'onBeforeEnemyAttack',
  'onEnemyAttack',
])
function callHook(ctx, i, name, st, extra) {
  var hk = ctx.members[i].hooks[name]
  if (typeof hk !== 'function') return undefined
  const solo = st.shared.territory
  if (
    solo != null &&
    solo !== i &&
    allyReactions.has(name) &&
    !retainedInTerritory.has(ctx.members[i].charId)
  ) {
    const opening =
      extra.actor === solo &&
      extra.skill?.slot === 'ult' &&
      (name === 'onAnyActionStart' || name === 'onAnyAction')
    if (!opening) return
  }
  return hk(Object.assign(hookApi(st, ctx, i), extra || {}))
}

// 结算一组伤害段，返回 { total, hits:[...] }
function dealHits(st, ctx, i, hits, entry, note) {
  // A resisted on-impact effect can be retried on the next impact. Apply
  // it before the normal damage calculation, never retroactively.
  const before = ctx.members[i].hooks.onBeforeHit
  if (before && st.rng)
    hits = hits.flatMap((h) =>
      h.count > 1 &&
      Number.isInteger(h.count) &&
      !h.trigger &&
      !h.additional &&
      !['dot', 'break', 'additional'].includes(h.dmgType)
        ? Array.from({ length: h.count }, () => ({ ...h, count: 1 }))
        : [h],
    )
  var total = 0,
    list = []
  for (var k = 0; k < hits.length; k++) {
    var h = hits[k]
    if (h.dmgType === 'dot' && !h._instant) continue // DoT 由敌人回合结算
    if (h.trigger && !h._instant) continue // 触发式伤害段（队友攻击/击破时）另行结算
    if (before) callHook(ctx, i, 'onBeforeHit', st, { hit: h, entry })
    const follow =
      h.dmgType === 'fua' || h.asFua
        ? followUpHit(hookApi(st, ctx, i), h, h.positions?.length ?? targetCount(ctx, h.target))
        : null
    var r = hitDamage(st, ctx, i, h, total, follow)
    follow?.finish?.()
    var dmg = r.total
    var hr = callHook(ctx, i, 'onHit', st, { hit: h, result: r, entry })
    if (typeof hr === 'number' && isFinite(hr)) dmg = hr
    if (st.rng) dmg = sampleHit(st, ctx, i, r, dmg)
    var type =
      h.scaling === 'true'
        ? 'true'
        : h.scaling === 'elation'
          ? 'elation'
          : h.scaling === 'break'
            ? 'break'
            : h.dmgType
    if (ctx.adjustDamage) dmg = adjustDamage(st, ctx, type, dmg, h, r, entry)
    addDamage(st, ctx, i, type, dmg, h, r)
    if (h.dmgType === 'dot' && dmg > 0)
      for (let j = 0; j < ctx.members.length; j++)
        callHook(ctx, j, 'onDotDamage', st, { actor: i, hit: h, result: r, entry })
    total += dmg
    list.push({
      charId: ctx.members[i].charId,
      memo: h.asMemo || h.dmgType === 'memo' || undefined,
      ...(r.renewal ? { renewal: r.renewal } : {}),
      ...(ctx.hasLayers || ctx.hasDevour || ctx.hasLycan || ctx.hasCorrosion || st.enemy.samEnergy
        ? {
            uncertainTarget:
              (h.target === 'random' || h.target === 'bounce' || !!h.spread) && r.positions?.length > 1,
            additional: h.additional,
          }
        : {}),
      element: h.element || ctx.members[i].element,
      factors: r.factors,
      type,
      position: r.position,
      positions: r.positions,
      portions: r.portions,
      target: h.target + (r.targets > 1 ? '×' + r.targets : '') + (h.count > 1 ? ' ' + h.count + '段' : ''),
      dmg: dmg,
      note:
        note ||
        (h.additional ? '附加 ' : '') +
          h.scaling +
          '×' +
          round4(h.mult) +
          (h.extraStat ? '+' + round4(h.extraMult) + '×' + h.extraStat : ''),
    })
  }
  if (entry) {
    entry.damage = (entry.damage || 0) + total
    entry.hits = (entry.hits || []).concat(list)
  }
  return { total: total, hits: list }
}

function registerDots(st, ctx, i, rs) {
  rs.hits.forEach(function (h) {
    if (h.dmgType !== 'dot' || h.trigger) return
    markDebuff(st, ctx, i)
    var key = rs.id + ':' + h.idx
    var dur = h.duration || 2
    var d = null
    for (var k = 0; k < st.enemy.dots.length; k++) if (st.enemy.dots[k].key === key) d = st.enemy.dots[k]
    if (d) d.remaining = Math.max(d.remaining, dur)
    else
      st.enemy.dots.push({
        key: key,
        owner: i,
        remaining: dur,
        skillSlot: rs.slot,
        hitIdx: h.idx,
        name: rs.name,
      })
  })
}

// 触发式伤害段的挂载：onAllyAttack → 队伍光环；onBreakRecover → 敌人身上的触发器
function registerTriggers(st, ctx, i, rs) {
  var m = ctx.members[i]
  rs.hits.forEach(function (h) {
    if (h.trigger === 'onAllyAttack') {
      var ally = (m.ch.skills || []).some(function (s0) {
        return (
          s0.id === rs.id &&
          (s0.effects || []).some(function (e) {
            return e.target === 'ally'
          })
        )
      })
      var holders = ally ? resolveTargets(ctx, i, 'ally') : resolveTargets(ctx, i, 'allies')
      if (!holders.length) holders = [i]
      var key = rs.id + ':' + h.idx
      var dur = rs.effectDuration || h.duration || 2
      var tick = holders.length === 1 ? holders[0] : i
      var tu = st.units[tick]
      st.auras = (st.auras || []).filter(function (a) {
        return a.key !== key
      })
      st.auras.push({
        key: key,
        owner: i,
        slot: rs.slot,
        hitIdx: h.idx,
        holders: holders,
        remaining: dur,
        tick: tick,
        appliedIn: tu.inTurn ? tu.turns : -1,
        name: rs.name,
      })
    } else if (h.trigger === 'onBreakRecover') {
      var k2 = rs.id + ':' + h.idx
      st.enemy.triggers = (st.enemy.triggers || []).filter(function (a) {
        return a.key !== k2
      })
      st.enemy.triggers.push({
        key: k2,
        owner: i,
        slot: rs.slot,
        hitIdx: h.idx,
        remaining: rs.effectDuration || 2,
        appliedIn: st.units[i].inTurn ? st.units[i].turns : -1,
        name: rs.name,
      })
    }
  })
}

// 队友攻击后：触发光环附加伤害 + 各成员 trigger=onAllyAttack 的效果
function onTeamAttack(st, ctx, attacker, entry) {
  var auras = st.auras || []
  for (var k = 0; k < auras.length; k++) {
    var a = auras[k]
    if (a.owner === attacker || a.holders.indexOf(attacker) < 0) continue
    var om = ctx.members[a.owner]
    var rs = om.skills[a.slot]
    var h = rs && rs.hits[a.hitIdx]
    if (!h) continue
    var hh = Object.assign({}, h, { _instant: true })
    var who = h.triggerActor === 'holder' ? attacker : a.owner
    var r = dealHits(st, ctx, who, [hh], null, a.name + '·附加')
    if (entry && r.total) {
      entry.damage = (entry.damage || 0) + r.total
      entry.hits = entry.hits.concat(
        r.hits.map(function (x) {
          return Object.assign({}, x, { note: ctx.members[who].name + '·' + a.name + '（附加）' })
        }),
      )
    }
  }
  for (var i = 0; i < ctx.members.length; i++) fireTriggers(st, ctx, i, 'allyAttack')
}

function tickAuras(st, i) {
  if (!st.auras || !st.auras.length) return
  var u = st.units[i]
  st.auras = st.auras.filter(function (a) {
    if (a.tick !== i) return true
    if (a.appliedIn !== u.turns) a.remaining -= 1
    return a.remaining > 0
  })
  if (st.enemy.triggers && st.enemy.triggers.length) {
    st.enemy.triggers = st.enemy.triggers.filter(function (a) {
      if (a.owner !== i) return true
      if (a.appliedIn !== u.turns) a.remaining -= 1
      return a.remaining > 0
    })
  }
}

function recordBreakDamage(st, ctx, i, entry, position, exo, partial) {
  const m = ctx.members[i]
  const hit = {
    scaling: 'break',
    mult: 1,
    count: 1,
    target: 'single',
    position,
    element: m.element,
    dmgType: 'break',
  }
  if (!exo && ctx.individualAttacks && ctx.foes[position].cfg.attackId === 3025010)
    addChoirLayer(st, ctx.foes[position].cfg, entry)
  // Only the final natural bar has just changed state. Partial layers
  // still have DR. Exo damage is dealt against a previously broken enemy.
  hit.initialBreak = !exo && !partial
  let damage = hitDamage(st, ctx, i, hit, 0).total * (exo || partial ? 1 : 0.9)
  if (ctx.adjustDamage) damage = adjustDamage(st, ctx, 'break', damage, hit, null, entry)
  addDamage(st, ctx, i, 'break', damage, hit)
  if (!entry) return
  entry.damage = (entry.damage || 0) + damage
  entry.hits.push({
    target: 'single',
    position,
    charId: m.charId,
    element: m.element,
    type: 'break',
    dmg: damage,
    exo,
    partial,
    note: '击破',
  })
  entry.note = (entry.note ? entry.note + '；' : '') + '击破'
}

function deplete(st, ctx, i, entry, position, amount) {
  const m = ctx.members[i]
  const en = targetAt(st, position)
  const extra = extraState(st, position)
  const exo = en.broken
  const remaining = exo ? extra.exo : en.toughness
  if (!(remaining > 0)) return
  if (entry) entry.toughnessReduced = (entry.toughnessReduced || 0) + Math.min(remaining, amount)
  if (exo) {
    extra.exo -= amount
    if (extra.exo > 1e-9) return
    extra.exo = 0
  } else {
    en.toughness -= amount
    // https://honkai-star-rail.fandom.com/wiki/Tutorial/Multi-Layer_Toughness
    // Surplus crosses equal natural bars but never transfers to Exo.
    const bar = ctx.foes[position].toughness
    if (remaining > bar && bar > 0) {
      const before = Math.ceil((remaining - 1e-9) / bar)
      const after = Math.max(1, Math.ceil((en.toughness - 1e-9) / bar))
      for (let j = after; j < before; j++) recordBreakDamage(st, ctx, i, entry, position, false, true)
    }
    if (en.toughness > 1e-9) return
    en.toughness = 0
    en.broken = true
    breakReplication(en)
    if (ctx.individualAttacks) {
      const hot = !!en.heated
      if (ctx.hasLycan && ctx.foes[position].cfg.attackId === 2033010)
        breakLycan(st, ctx, position, refreshEnemySpeed, entry)
      if (ctx.hasVessels && ctx.foes[position].cfg.attackId === 4034010) breakVessels(st, ctx, position)
      if (ctx.hasDream && ctx.foes[position].cfg.attackId === 3014020) breakDream(st, ctx, position)
      interruptEnemy(en, ctx.foes[position].cfg)
      if (en.captive != null) freeCaptive(st, ctx, en)
      if (ctx.foes[position].cfg.attackId === 1012040) delay(en, 0.5)
      if (ctx.foes[position].cfg.attackId === 3025010) delay(en, skillInfo(302501014).params[0])
      if (en.sharedWith != null) delay(en, skillInfo(302501014).params[2])
      if (hot) refreshEnemySpeed(st, ctx, position)
    }
    if (en.minion) delete en.fastTurn
    openExo(st, ctx, position)
  }
  en.breaks++
  const breaker = hookApi(st, ctx, i)
  const status = rollBreakStatus(breaker, entry, position)
  if (status) markDebuff(st, ctx, i)
  recordBreakDamage(st, ctx, i, entry, position, exo, false)
  delay(en, !exo && ctx.foes[position].cfg.protection === 'shell' ? 1 : 0.25)
  if (status) {
    breaker.entry = entry
    addBreakStatus(breaker, position)
  }
  if (m.thief) applyInstant(st, ctx, i, i, { stat: 'energyFlat', value: 3 })
  for (const bm of ctx.members) {
    for (const hit of bm.breakHits) {
      const bhh = { ...hit, position, element: bm.element }
      let bd = hitDamage(st, ctx, bm.idx, bhh, 0).total
      if (ctx.adjustDamage) bd = adjustDamage(st, ctx, 'break', bd, bhh, null, entry)
      addDamage(st, ctx, bm.idx, 'break', bd, bhh)
      if (entry) {
        entry.damage = (entry.damage || 0) + bd
        entry.hits.push({
          position,
          target: bhh.target,
          charId: bm.charId,
          element: bm.element,
          type: 'break',
          dmg: bd,
          note: bm.name + '·击破触发',
        })
      }
    }
  }
  for (const bm of ctx.members) callHook(ctx, bm.idx, 'onBreak', st, { breaker: i, entry, position, exo })
}

function reduceToughness(st, ctx, i, rs, entry) {
  const m = ctx.members[i]
  const E = ctx.enemyCfg
  const direct = directHits(rs)
  if (!direct.length) return
  const tg = rs.toughness || {}
  const bonus = st.shared.extraToughness?.[i]
  if (!tg.parts && !tg.main && !tg.aoe && !tg.random && !tg.other && !bonus) return
  const { bag } = combatStats(st, ctx, i)
  const efficiency = 1 + Math.min(3, bag.weaknessBreakEfficiency || 0)
  const implant = 'weak_' + m.element
  let converted = 0
  const convertedByTarget = ctx.enemyCount > 1 ? Array(ctx.enemyCount).fill(0) : null

  // Explicit hit splits take effect in order. A hit that depletes the main
  // bar gets the normal 10% DR. Later hits can reduce Exo-Toughness and
  // contribute to one Super Break conversion at the end of the action.
  // https://honkai-star-rail.fandom.com/wiki/Toughness
  // https://honkai-star-rail.fandom.com/wiki/Damage
  const parts = tg.parts || [tg]
  for (const part of bonus ? parts.concat(bonus) : parts) {
    const split = typeof part === 'number'
    const weight = split ? part : 1
    // A late attack may consume charges earned by earlier hits in this action.
    const bar = split ? tg : typeof part === 'function' ? part(hookApi(st, ctx, i), entry) : part
    if (bar.stop) break
    if (tg.parts && (split || bar.hits)) {
      const hits = split ? direct.map((h) => ({ ...h, mult: h.mult * weight })) : bar.hits
      dealHits(st, ctx, i, hits, entry)
    }
    const scale = weight * (bar.fixed ? 1 : efficiency)
    // Unspecified bounces have no individual target in the source data.
    // Known bounces carry a position. Apply each target's own bar, with
    // pre-hit DR only for The Dahlia's conversion on intact targets.
    const random = num(bar.random, 0) / (bar.positions?.length || ctx.enemyCount)
    const fallback = Math.min(1, Math.max(bag.ignoreWeaknessRatio || 0, bar.ignoreWeaknessRatio || 0))
    for (let p = 0; p < ctx.enemyCount; p++) {
      const specific =
        p === (bar.focus ?? 0)
          ? num(bar.main, 0)
          : (bar.near ? bar.near.includes(p) : p <= 2)
            ? num(bar.adjacent, 0)
            : 0
      const area = num(bar.aoe, 0) + (bar.positions && !bar.positions.includes(p) ? 0 : random)
      const other = p > 0 && p === (bar.position ?? 1) ? num(bar.other, 0) : 0
      const en = targetAt(st, p)
      const broken = en.broken || E.alwaysBroken
      const fraction =
        bag.ignoreWeakness ||
        ctx.foes[p].weak[m.element] ||
        broken ||
        en.debuffs.some((b) => b.stat === implant && b.value > 0)
          ? 1
          : fallback
      const amount = (specific + area + other) * scale * fraction
      if (!(amount > 0) || en.sanctionTurns || protectedSam(st, ctx) || protectedByMinions(st, ctx, p))
        continue
      if (preventBreak(st, ctx, entry, p)) continue
      if (broken || bag.superBreakUnbroken) {
        const contribution = amount * (broken ? 1 : 0.9)
        converted += contribution
        if (convertedByTarget) convertedByTarget[p] += contribution
      }
      if (!E.alwaysBroken && E.allowBreak !== false) deplete(st, ctx, i, entry, p, amount)
    }
  }

  if (!(converted > 0)) return
  const s = combatStats(st, ctx, i)
  const sb = s.bag.superBreak || 0
  if (!(sb > 0)) return
  const damageAt = (reduction, position) => {
    const subject = ctx.foes[position]
    if (!reduction) return 0
    const eb = enemyBag(st, position)
    const stats = position && m.targetGear ? combatStats(st, ctx, i, position) : s
    const g = (k) => (stats.bag[k] || 0) + (eb[k] || 0)
    return (
      superBreakHit({
        toughnessReduced: reduction,
        superBreak: sb,
        breakEffect: stats.breakEffect,
        vulnerability: [
          g('vuln') +
            g('vuln_' + m.element) +
            g('vuln_break') +
            g('vuln_superBreak') +
            g('vuln_routed_' + i) +
            (subject.cfg.copyOf === i ? 1 : 0) +
            bossVulnerability(st, ctx, position) +
            num(E.extraVuln, 0),
        ],
        res: subject.cfg.res?.[m.element] ?? 0.2,
        resShred:
          g('resShred') +
          g('resShred_' + m.element) +
          g('resPen') +
          g('resPen_' + m.element) +
          g('resPen_break') +
          num(E.extraResShred, 0),
        attackerLevel: m.level,
        targetLevel: subject.level,
        defShred: g('defShred') + num(E.extraDefShred, 0),
        defIgnore: g('defIgnore') + g('defIgnore_break') + g('defIgnore_superBreak'),
      }).damage *
      (st.shared.duel ? challengerFactor(st, i, position) : 1) *
      armorMultiplier(st, ctx, position) *
      (ctx.hasBeacon ? beaconFactor(st, ctx) : 1) *
      (1 + g('dmgBonus_superBreak')) *
      (1 + g('dmgBonus_break'))
    )
  }
  const local =
    convertedByTarget &&
    (ctx.mixedEnemies || ctx.hasArmor || st.shared.localModifiers || m.targetGear) &&
    convertedByTarget.map(damageAt)
  let d = local ? local.reduce((a, b) => a + b, 0) : damageAt(converted, 0)
  const split = convertedByTarget && {
    positions: convertedByTarget.map((_, k) => k),
    portions: local && d > 0 ? local.map((v) => v / d) : convertedByTarget.map((v) => v / converted),
  }
  if (ctx.adjustDamage) d = adjustDamage(st, ctx, 'superBreak', d, undefined, split, entry)
  addDamage(st, ctx, i, 'superBreak', d, undefined, split)
  if (entry) {
    entry.damage = (entry.damage || 0) + d
    entry.hits.push({
      target: 'enemy',
      positions: split?.positions,
      portions: split?.portions,
      charId: m.charId,
      element: m.element,
      type: 'superBreak',
      dmg: d,
      note: '超击破',
    })
  }
}

function round1(v) {
  return Math.round(v * 10) / 10
}
function round2(v) {
  return Math.round(v * 100) / 100
}
function round4(v) {
  return Math.round(v * 10000) / 10000
}

function buffLabels(st, i) {
  return st.units[i].buffs.map(function (b) {
    return (
      b.label + (b.stacks > 1 ? '×' + b.stacks : '') + (b.remaining != null ? '(' + b.remaining + ')' : '')
    )
  })
}

// 施放一个技能（普攻/战技/终结技/强化…）
// opt: { noHits, noSP, noEnergy, spCost, followUps }
export function castSkill(st, ctx, i, rs, code, opt) {
  if (ctx.enemyCfg.defeatAll) {
    ctx = combatView(st, ctx)
    if (rs === ctx.root.members[i].skills[rs.slot]) rs = ctx.members[i].skills[rs.slot]
  }
  // An earlier attack in a reaction queue (e.g. an Aha Instant) may have
  // finished the encounter. Do not spend resources or hit the next wave.
  if (cleared(st, ctx)) return { damage: 0, hits: [], buffs: [], action: code }
  opt = opt || {}
  var m = ctx.members[i]
  const previousSource = st._source
  if (ctx.enemyCfg.reinforcements) st._source = { caster: i, slot: rs.slot, code }
  if (m.hooks.resolveCast) rs = callHook(ctx, i, 'resolveCast', st, { skill: rs, code }) || rs
  if (opt.outrage) rs = outrageBasic(hookApi(st, ctx, i), rs)
  if (st.shared.duel?.hero === i && rs.hits?.length && !opt.noHits) rs = duelTarget(hookApi(st, ctx, i), rs)
  if (st.rng || ctx.enemyCfg.defeatAll) rs = sampleBounces(st, ctx, i, rs)
  if (st.shared.ultsAsFua && rs.slot === 'ult')
    rs = { ...rs, hits: rs.hits.map((h) => ({ ...h, asFua: true })) }
  var u = st.units[i]
  if (ctx.individualAttacks && TRIGGER_OF_SLOT[rs.slot] === 'onSkill') watchSkill(st, ctx, i)
  if (st.enemy.nikadorReady && (TRIGGER_OF_SLOT[rs.slot] === 'onSkill' || rs.slot === 'ult')) raiseGlory(u)
  var s0 = combatStats(st, ctx, i)
  const startSP = st.sp,
    startEnergy = u.energy
  const lifted = rs.slot === 'ult' && ctx.hasMarks && clearOronyx(st, ctx, i)
  if (rs.slot === 'ult') {
    if (m.ultResource !== 'custom')
      u.energy = Math.max(0, u.energy - (rs.ultCost ?? m.ch.ultCost ?? m.energyMax))
    u.ultTurns = 0
    if (m.member.lightcone?.id === '23030') ultimateGear(hookApi(st, ctx, i))
  }
  if (!opt.noSP) {
    var cost = opt.spCost != null ? num(opt.spCost, 0) : rs.spCost
    changeSP(st, ctx, i, rs.spGain - cost, opt.squamaUsed)
  }
  var attack = isAttackSkill(rs) && !opt.noHits
  const gates =
    ctx.hasGate && attack && (TRIGGER_OF_SLOT[rs.slot] === 'onSkill' || rs.slot === 'ult')
      ? observers(st, ctx)
      : 0
  if (ctx.summons?.kind === 'swarm') st._source.attack = attack
  var entry = {
    av: round2(st.av),
    actor: m.name,
    charId: m.charId,
    action: code,
    ...(st.enemy.nikadorReady && { glory: glory(u) }),
    ...(lifted ? { lifted: 'oronyx' } : {}),
    ...(opt.outrage ? { outrage: true } : {}),
    ...(rs.toughness?.focus != null ? { focus: rs.toughness.focus } : {}),
    ...(st.shared.resurging && code !== 'E*' && !previousSource ? { resurgence: true } : {}),
    skillId: rs.id,
    skillName: rs.name,
    damage: 0,
    sp: 0,
    energy: 0,
    hits: [],
    buffs: [],
  }
  st._depth = (st._depth || 0) + 1
  if (rs.slot === 'ult' && u.custom.antinomy) entry.antinomy = useAntinomy(hookApi(st, ctx, i))
  const paid = opt.noSP ? 0 : Math.max(0, Math.min(startSP, cost - (opt.squamaUsed || 0)))
  if (paid && st.enemy.samEnergy && ctx.enemyCfg.scriptAttack) {
    const api = hookApi(st, ctx, i)
    const before = api.custom.hpRatio ?? 1
    consumeHp(api, i, samLoss(ctx, s0, 1.6))
    entry.sam = { cost: (before - (api.custom.hpRatio ?? 1)) * s0.hp }
  }
  const previousDebuff = st.debuffApplied,
    previousOwners = st.debuffOwners
  st.debuffApplied = false
  st.debuffOwners = 0
  // 施放效果（理想化：先于伤害生效）
  if ((ctx.hasBarriers || ctx.hasMara) && attack) stripStatue(st, ctx, m.charId, rs, entry)
  if (attack) stackEntanglement(st, ctx, rs)
  const isFua = attack && (code === 'F' || directHits(rs).some((h) => h.asFua || h.dmgType === 'fua'))
  fireTriggers(st, ctx, i, 'cast', rs.slot, rs.id, attack, isFua)
  castRelics(hookApi(st, ctx, i), rs)
  if (st._depth <= 3)
    for (var j = 0; j < ctx.members.length; j++) {
      callHook(ctx, j, 'onAnyActionStart', st, {
        actor: i,
        skill: rs,
        code,
        entry,
        spCost: opt.noSP ? 0 : cost,
        isAttack: attack,
        isFua,
      })
    }
  if (
    m.kalpagni &&
    attack &&
    attackPositions({ ctx, skill: rs, isAttack: attack, state: st }).some(
      (p) => ctx.foes[p].weak.Fire || buffBag(targetAt(st, p).debuffs).weak_Fire,
    )
  )
    applyEffect(st, ctx, i, m.kalpagni)
  callHook(ctx, i, 'onAction', st, { skill: rs, code, entry, phase: 'before', isAttack: attack, isFua })
  if (ctx.opts.details) {
    entry.snapshot = snapshot(hookApi(st, ctx, i), startSP, startEnergy, rs.slot === 'memo')
    if (opt.squamaUsed) entry.snapshot.squamaUsed = opt.squamaUsed
  }
  if (!opt.noHits) {
    const attackSkill = splitAttack(st, ctx, i, rs)
    if (!attackSkill.toughness?.parts) dealHits(st, ctx, i, attackSkill.hits, entry)
    registerDots(st, ctx, i, rs)
    registerTriggers(st, ctx, i, rs)
    applySpecials(st, ctx, i, rs, entry)
    reduceToughness(st, ctx, i, attackSkill, entry)
    if (st.enemy.samEnergy && attack) {
      const base = paidDamage(entry, m.charId)
      const spent = base > 0 ? paid : 0
      if (spent) {
        let fire = base * 0.3
        const hit = {
          position: 0,
          target: 'single',
          element: 'Fire',
          type: 'additional',
          additional: true,
          charId: m.charId,
          dmg: fire,
          note: 'Горящие очки навыков',
        }
        if (ctx.adjustDamage) hit.dmg = fire = adjustDamage(st, ctx, 'additional', fire, hit, null, entry)
        addDamage(st, ctx, i, 'additional', fire, hit)
        entry.hits.push(hit)
        entry.damage += fire
        entry.sam = { ...entry.sam, spent, fire }
      }
      afterSamAttack(st, ctx, entry, spent)
      if (entry.sam?.end) refreshEnemySpeed(st, ctx)
    }
  }
  if (!opt.noEnergy) gainEnergy(st, ctx, i, rs.energyGain * (1 + s0.energyRegen))
  u.counts[code] = (u.counts[code] || 0) + 1
  u.rot += (u.rot ? ' ' : '') + code
  callHook(ctx, i, 'onAction', st, { skill: rs, code, entry, phase: 'after', isAttack: attack, isFua })
  afterRelics(hookApi(st, ctx, i), rs, attack)
  gearAfterCast(hookApi(st, ctx, i), rs, attack)
  if (m.worldCone && rs.slot === 'skill') {
    u.buffs = u.buffs.filter((b) => b.key !== 'lc:23004:1' && b.key !== 'lc:23004:2')
  }
  if (attack && st._depth <= 2) onTeamAttack(st, ctx, i, entry)
  notifyAction(st, ctx, i, rs, code, entry, attack, isFua)
  st.debuffApplied = previousDebuff
  st.debuffOwners = previousOwners
  st._depth -= 1
  if (
    ctx.hasJoy &&
    st.custom[m.charId].threats?.bliss &&
    (rs.slot === 'basic' || rs.slot === 'enhancedBasic')
  )
    consumeBliss(hookApi(st, ctx, i), entry)
  entry.sp = st.sp
  entry.energy = round1(u.energy)
  entry.buffs = buffLabels(st, i)
  if (gates) sanctionCast(st, ctx, gates, entry)
  if (ctx.hasDream) onDreamCast(st, ctx, i, rs, code, entry)
  finishEvent(st, ctx, entry)
  if (ctx.enemyCfg.reinforcements) {
    st._source = previousSource
    settle(st, ctx)
  }
  if (gates && !st._depth && !st._ticking && !cleared(st, ctx))
    admit(st, ctx, refreshEnemySpeed, finishEvent, followerEvent)
  resolvedAction(st, ctx, i, rs, code, entry, attack, isFua)
  if (rs.slot === 'memo') {
    const sprite = st.custom[m.charId]?.sprite
    if (sprite?.buffs) sprite.buffs = tickBuffs(sprite.buffs, 0).list
  }
  return entry
}

// skill.specials：dotDetonate（引爆 DoT）、percentOfDamage（按本次伤害比例的真实伤害）；hpLostScaling 忽略
function applySpecials(st, ctx, i, rs, entry) {
  var sp = rs.specials
  if (!sp || !sp.length) return
  for (var k = 0; k < sp.length; k++) {
    var x = sp[k]
    if (x.kind === 'dotDetonate' && x.ratio > 0) detonateDots(st, ctx, i, x.ratio, null, entry)
    else if (x.kind === 'percentOfDamage' && x.ratio > 0 && /真实伤害/.test(x.raw || '')) {
      var d = (entry.damage || 0) * x.ratio
      if (ctx.adjustDamage) d = adjustDamage(st, ctx, 'true', d, null, null, entry)
      addDamage(st, ctx, i, 'true', d)
      entry.damage = entry.damage + d
      entry.hits.push({
        charId: ctx.members[i].charId,
        type: 'true',
        target: 'single',
        dmg: d,
        note: '真实伤害 ' + round4(x.ratio) + '×本次伤害',
      })
    }
  }
}

function castFua(st, ctx, i) {
  var m = ctx.members[i]
  var n = m.policy.fuaPerTurn == null ? 1 : num(m.policy.fuaPerTurn, 1)
  for (var c = 0; c < n; c++) {
    for (var k = 0; k < m.fuaSkills.length; k++) {
      var rs = m.fuaSkills[k]
      var s0 = combatStats(st, ctx, i)
      var entry = {
        av: round2(st.av),
        actor: m.name,
        charId: m.charId,
        action: 'F',
        skillId: rs.id,
        skillName: rs.name + '（追加攻击）',
        damage: 0,
        sp: 0,
        energy: 0,
        hits: [],
        buffs: [],
      }
      st._depth = (st._depth || 0) + 1
      const previousSource = st._source
      if (ctx.enemyCfg.reinforcements) st._source = { caster: i, slot: 'fua', code: 'F', attack: true }
      const previousDebuff = st.debuffApplied,
        previousOwners = st.debuffOwners
      st.debuffApplied = false
      st.debuffOwners = 0
      stackEntanglement(st, ctx, rs)
      fireTriggers(st, ctx, i, 'fua', 'fua', rs.id, true)
      if (st._depth <= 3)
        for (let j = 0; j < ctx.members.length; j++)
          callHook(ctx, j, 'onAnyActionStart', st, {
            actor: i,
            skill: rs,
            code: 'F',
            entry,
            spCost: 0,
            isAttack: true,
            isFua: true,
          })
      callHook(ctx, i, 'onAction', st, {
        skill: rs,
        code: 'F',
        entry,
        phase: 'before',
        isAttack: true,
        isFua: true,
      })
      if (ctx.opts.details) entry.snapshot = snapshot(hookApi(st, ctx, i), st.sp, st.units[i].energy)
      dealHits(st, ctx, i, rs.hits, entry)
      reduceToughness(st, ctx, i, rs, entry)
      var u = st.units[i]
      gainEnergy(st, ctx, i, rs.energyGain * (1 + s0.energyRegen))
      u.counts.F = (u.counts.F || 0) + 1
      u.rot += (u.rot ? ' ' : '') + 'F'
      callHook(ctx, i, 'onAction', st, {
        skill: rs,
        code: 'F',
        entry,
        phase: 'after',
        isAttack: true,
        isFua: true,
      })
      afterRelics(hookApi(st, ctx, i), rs, true)
      if (st._depth <= 2) onTeamAttack(st, ctx, i, entry)
      notifyAction(st, ctx, i, rs, 'F', entry, true, true)
      st.debuffApplied = previousDebuff
      st.debuffOwners = previousOwners
      st._depth -= 1
      entry.sp = st.sp
      entry.energy = round1(u.energy)
      entry.buffs = buffLabels(st, i)
      finishEvent(st, ctx, entry)
      if (ctx.enemyCfg.reinforcements) {
        st._source = previousSource
        settle(st, ctx)
      }
      resolvedAction(st, ctx, i, rs, 'F', entry, true, true)
    }
  }
}

// Finish all on-hit/passive effects before a listener such as Acheron
// decides whether this action applied at least one debuff.
function notifyAction(st, ctx, actor, skill, code, entry, isAttack, isFua) {
  if (st.echo) gainEcho(st, skill.slot)
  if (isAttack && st.shared.duel?.hero === actor) personalMorale(hookApi(st, ctx, actor), entry, skill)
  if (ctx.hasCorrosion && isAttack) recoverCorrosion(hookApi(st, ctx, actor), entry, skill)
  if (st._depth > 3) {
    if (isAttack && ctx.hasLayers) finishArmor(st, ctx, actor, entry)
    return
  }
  const event = { actor, actorMember: ctx.members[actor], skill, code, entry, isAttack, isFua }
  for (const hook of ['onAnyAction', 'onDebuffsResolved']) {
    for (const m of ctx.members)
      if (m.hooks[hook]) {
        event.debuffApplied = st.debuffApplied
        callHook(ctx, m.idx, hook, st, event)
      }
  }
  if (isAttack && ctx.hasLayers) finishArmor(st, ctx, actor, entry)
}
function finishArmor(st, ctx, actor, entry) {
  const rewards = damageArmor(st, ctx, actor, entry)
  if (entry.titanEnergy) {
    for (const ally of ctx.members) {
      if (specialResources.has(ally.charId) || !ally.energyMax) continue
      const unit = st.units[ally.idx],
        before = unit.energy
      gainEnergy(st, ctx, ally.idx, ally.energyMax * 0.15)
      entry.titanEnergy.push({ charId: ally.charId, amount: round2(unit.energy - before) })
    }
  }
  const m = ctx.members[actor]
  if (!rewards.length || specialResources.has(m.charId)) return
  // AddMaxSPRatio is a fraction of the normal Energy cap, with no ERR.
  const before = st.units[actor].energy
  for (const fraction of rewards) gainEnergy(st, ctx, actor, m.energyMax * fraction)
  entry.armorEnergy = round2(st.units[actor].energy - before)
}
function awardFortune(st, ctx, kind) {
  const beforeSP = st.sp
  if (kind !== 'energy') changeSP(st, ctx, null, 2)
  const prize = { kind, sp: st.sp - beforeSP, energy: [] }
  if (kind !== 'sp')
    for (const m of ctx.members) {
      if (specialResources.has(m.charId) || !(m.energyMax > 0)) continue
      const u = st.units[m.idx]
      const before = u.energy
      gainEnergy(st, ctx, m.idx, 20 * (1 + combatStats(st, ctx, m.idx).energyRegen))
      prize.energy.push({ charId: m.charId, amount: round2(u.energy - before) })
    }
  return prize
}
function rewardDefeat(st, ctx, event) {
  const { actor, entry } = event
  const m = ctx.members[actor]
  if (m && !specialResources.has(m.charId)) {
    const amount = ctx.enemyCfg.reinforcements.energy * (1 + combatStats(st, ctx, actor).energyRegen)
    entry.defeat.energy = round2(amount)
    gainEnergy(st, ctx, actor, amount)
  }
  if (ctx.hasMarks) {
    const lifted = clearAquila(st, ctx, actor, event.position)
    if (lifted != null) entry.defeat.lifted = ctx.members[lifted].charId
  }
  if (ctx.hasLycan && ctx.foes[event.position].cfg.attackId === 2033010) lycanDeath(st, ctx, event.position)
  if (ctx.hasKafka && ctx.foes[event.position].cfg.attackId === 2004010)
    dispelDomination(hookApi(st, ctx, 0), event.position)
  if (ctx.hasDevour && ctx.foes[event.position].cfg.attackId === 5023020)
    devourDeath(hookApi(st, ctx, m?.idx ?? 0), event.position, entry, m?.idx ?? null)
  const lotus = ctx.foes[event.position].cfg.attackId
  if (lotus === 8012200 || lotus === 8012202) {
    const before = st.sp
    changeSP(st, ctx, null, skillInfo(lotus * 100 + 3).params[0])
    entry.defeat.lotusSP = st.sp - before
    entry.sp = st.sp
  }
  if (event.prize) entry.defeat.prize = awardFortune(st, ctx, event.prize)
  for (const member of ctx.members) callHook(ctx, member.idx, 'onDefeat', st, event)
  if (m) entry.energy = round1(st.units[actor].energy)
}
// Apply natural defeats to the outgoing HP bar only. A phase transition
// or final kill dismisses survivors without transfer or kill rewards.
function resolveCopies(st, ctx) {
  const amounts = {}
  for (const p of [...st.shared.defeated]) {
    if (p) amounts[p] = loseEnemyHP(st, ctx, 0, transferRatio, 'copy')
  }
  const batch = defeatBatch(st, ctx)
  const body = batch.filter((e) => !e.position)
  const gone = []
  for (const event of batch) {
    const { position, entry } = event
    if (!position) continue
    gone.push(position)
    entry.defeat.copy = { amount: round1(amounts[position]) }
    entry.skillName = 'Победа над копией'
    rewardDefeat(st, ctx, event)
    finishEvent(st, ctx, entry)
  }
  if (body.length) {
    for (const en of st.enemy.sides) if (!en.defeat) gone.push(en.position)
    body[0].defeated = [0]
  }
  if (gone.length) {
    eliminate(st, ctx, gone)
    for (const m of ctx.members) callHook(ctx, m.idx, 'onFormationChange', st, {})
  }
  return body
}
function resolveFollowers(st, ctx) {
  if (ctx.hasStatues) shatterStatues(st, ctx, enemyBag, hookApi)
  if (st.enemy.replication || ctx.summons?.kind === 'fish') burstFollowers(st, ctx, enemyBag)
  if (ctx.summons?.kind === 'arm' && (st.enemy.defeat || st.enemy.sides[0]?.defeat)) lostArm(st, ctx, 1)
  const batch = defeatBatch(st, ctx)
  const body = batch.find((e) => !e.position)
  const sides = batch.filter((e) => e.position)
  for (const { entry } of sides) entry.defeat.minion = true
  if (body) {
    const all = st.field.slots.map((_, i) => i)
    for (const e of batch) e.defeated = all
    return [...sides, body]
  }
  lostFollowers(
    st,
    sides.map((e) => e.position),
  )
  return batch
}
function settleSummons(st, ctx) {
  if (cleared(st, ctx)) return
  if (st.enemy.replication && !st.enemy.sides.length) {
    const swarm = dropReplication(st, ctx, refreshEnemySpeed)
    finishEvent(st, ctx, {
      action: 'swarm',
      skillName: 'Репликация снята',
      av: st.av,
      position: 0,
      actor: ctx.foes[0].cfg.name,
      charId: null,
      damage: 0,
      hits: [],
      swarm,
    })
  }
  if (st.enemy.zandarSwitches == null) return
  const change = changeMode(st, ctx)
  if (change) {
    if (change.zandar.switched) refreshEnemySpeed(st, ctx)
    followerEvent(st, ctx, change)
  }
}
function settle(st, ctx) {
  if (st._depth || st._ticking || st._replacing) return
  if (!st.shared.defeated) {
    if (st.shared.departures) {
      const result = departures(st, ctx)
      if (result) {
        for (const m of ctx.members) {
          callHook(ctx, m.idx, 'onFormationChange', st, {})
          if (result.refocused) callHook(ctx, m.idx, 'onRefocus', st, { position: 0 })
        }
        finishEvent(st, ctx, result.event)
      }
    }
    if (ctx.summons) settleSummons(st, ctx)
    return
  }
  st._replacing = true
  if (ctx.hasAllies) burstEscorts(st, ctx, enemyBag, refreshEnemySpeed)
  if (ctx.escorts) escortLoss(st, ctx)
  if (ctx.hasVessels) vesselLoss(st, ctx)
  if (ctx.hasBrood) broodLoss(st, ctx)
  if (ctx.hasDream) tombLoss(st, ctx, gainEnergy, combatStats, specialResources)
  let changes =
    ctx.legion && st.field.slots[0] === ctx.legion.body && st.enemy.sides.length
      ? resolveCopies(st, ctx)
      : ctx.summons && st.field.slots[0] === ctx.summons.body && st.enemy.sides.length
        ? resolveFollowers(st, ctx)
        : defeatBatch(st, ctx)
  if (ctx.hasMara) changes = reviveSoldiers(st, ctx, changes, refreshEnemySpeed, finishEvent)
  const phases = takePhases(st, ctx, changes)
  for (const { entry, position } of phases) {
    if (ctx.hasVessels && entry.phase.kind === 'embers') clearVessels(st, ctx, position)
    for (const m of ctx.members) {
      callHook(ctx, m.idx, 'onReinforcement', st, {
        position,
        defeated: phases.map((x) => x.position),
        phaseChange: true,
      })
      if (entry.phase.kind === 'dream') nightEnergy(st, ctx, m, entry.phase.energy)
    }
    if (ctx.hasDream && entry.phase.kind === 'dream') beginNight(st, ctx, position)
    refreshEnemySpeed(st, ctx, position)
    finishEvent(st, ctx, entry)
  }
  const invasions = takeInvasions(st, ctx, changes)
  for (const { entry } of invasions) finishEvent(st, ctx, entry)
  const batch = phases.length || invasions.length ? changes.filter(({ entry }) => entry.defeat) : changes
  if (batch !== changes) {
    const gone = batch.map((e) => e.position)
    for (const e of batch) e.defeated = gone
  }
  if (!batch.length) {
    delete st._replacing
    if (st.shared.departures) settle(st, ctx)
    return
  }
  if (ctx.escorts) {
    for (const e of batch)
      if (ctx.foes[e.position].cfg.escortOf != null && ctx.foes[e.position].cfg.minion !== 'joy')
        e.entry.defeat.minion = true
    departures(st, ctx, batch)
  }
  const division = ctx.hasJoy && ctx.escorts ? prepareDivisions(hookApi(st, ctx, 0), batch) : undefined
  for (const event of batch) rewardDefeat(st, ctx, event)
  if (ctx.enemyCfg.defeatAll) {
    for (const { entry } of batch) {
      entry.skillName = entry.defeat.minion ? 'Победа над прислужником' : 'Победа над целью'
      finishEvent(st, ctx, entry)
    }
    const refocused = eliminate(st, ctx, batch[0].defeated, false, division)
    if (division) followerEvent(st, ctx, division)
    if (!cleared(st, ctx))
      for (const m of ctx.members) {
        if (!division) callHook(ctx, m.idx, 'onFormationChange', st, {})
        if (refocused) callHook(ctx, m.idx, 'onRefocus', st, { position: 0 })
      }
    if (ctx.summons) settleSummons(st, ctx)
    if (ctx.hasVessels && !cleared(st, ctx)) {
      const change = restoreVessels(st, ctx)
      if (change) followerEvent(st, ctx, change)
    }
    delete st._replacing
    return
  }
  replaceDefeated(st, ctx, batch)
  for (const event of batch) {
    for (const m of ctx.members) callHook(ctx, m.idx, 'onReinforcement', st, event)
    refreshEnemySpeed(st, ctx, event.position)
    finishEvent(st, ctx, event.entry)
  }
  delete st._replacing
}
function cleared(st, ctx) {
  return (
    st.shared.dreamWipe ||
    st.shared.stoppedAt != null ||
    (!!ctx.enemyCfg.reinforcements && (st.reachedAt != null || st.field?.slots.length === 0))
  )
}
function resolvedAction(st, ctx, actor, skill, code, entry, isAttack, isFua) {
  if ((st._responseDepth || 0) >= 3 || cleared(st, ctx)) return
  st._responseDepth = (st._responseDepth || 0) + 1
  const event = { actor, skill, code, entry, isAttack, isFua }
  for (let j = 0; j < ctx.members.length && !cleared(st, ctx); j++)
    callHook(ctx, j, 'onActionResolved', st, event)
  if (isAttack)
    for (let j = 0; j < ctx.members.length && !cleared(st, ctx); j++)
      callHook(ctx, j, 'onAttackResolved', st, event)
  st._responseDepth--
}

export function ultReady(st, ctx, i) {
  if (
    st.shared.territory != null ||
    cleared(st, ctx) ||
    incapacitated(st.custom[ctx.members[i].charId], st.units[i])
  )
    return false
  var m = ctx.members[i]
  if (m.charId === '1408' && ctx.novaIndex != null) return false
  if (!m.skills.ult || m.policy.ultMode === 'off') return false
  var u = st.units[i]
  var energyReady =
    m.ultResource === 'custom' ? (u.ultTurns || 0) >= m.customUltEvery : u.energy >= m.energyMax - 1e-6
  if (typeof m.hooks.ultReady === 'function') {
    var r = m.hooks.ultReady(Object.assign(hookApi(st, ctx, i), { energyReady: energyReady }))
    if (typeof r === 'boolean') return r
  }
  return energyReady
}
// 终结技进度 0..1（启发式用）
export function ultProgress(st, ctx, i) {
  var m = ctx.members[i],
    u = st.units[i]
  if (m.ultResource === 'custom' && !m.hooks.ultReady)
    return Math.min(1, (u.ultTurns || 0) / m.customUltEvery)
  return Math.min(1, u.energy / ultimateCost(m, st.custom[m.charId]))
}

function castUlt(st, ctx, i) {
  var m = ctx.members[i]
  const skill = m.hooks.resolveUlt?.(hookApi(st, ctx, i)) ?? m.skills.ult
  castSkill(st, ctx, i, skill, 'Q')
}

function fireAsapUlts(st, ctx, closing = false) {
  if (st.shared.resurging || (!closing && st.shared.resurgences?.length)) return
  var fired = true,
    guard = 0
  while (fired && guard++ < 8) {
    fired = false
    const victories = st.shared.defeats
    for (var i = 0; i < ctx.members.length; i++) {
      // Territory suspends the other clocks. Finish the paid action
      // before snapshotting those clocks, then let advance() cast it.
      if (closing && ctx.members[i].charId === '1408') continue
      if (ctx.members[i].policy.ultMode === 'asap' && ultReady(st, ctx, i)) {
        castUlt(st, ctx, i)
        if (st.shared.resurgences?.length) return
        fired = true
      }
    }
    // Consecutive ultimates can repay themselves from kills. In that case
    // the finite objective bounds the chain, not the no-progress guard.
    if (st.shared.defeats !== victories) guard = 0
  }
}

// 敌人回合：DoT 结算 → 击破恢复 → 减益递减
function refreshEnemySpeed(st, ctx, position = 0) {
  const en = targetAt(st, position)
  const slow = en.debuffs.reduce((n, b) => n + (b.stat === 'slow' ? b.value * b.stacks : b.slow || 0), 0)
  const next = Math.max(
    1,
    ctx.foes[position].spd *
      (1 +
        (en.samEnergy || en.replication ? 0.5 : 0) +
        (en.lycanHaste ?? 0) +
        (en.maraHaste ?? 0) +
        (en.duelHaste ?? 0) +
        (en.hypeHaste ?? 0) -
        slow) +
      (en.bugHaste ? 20 : 0) +
      (en.heated ? 100 : 0) +
      (en.sanctionTurns ? 30 : 0),
  )
  updateSpeed(en, st.av, next)
}
function receiveHit(st, ctx, packets, primary) {
  const source = hookApi(st, ctx, ownerOf(packets[0].index))
  const receipts = packets.map((hit, order) => {
    const j = hit.index
    const api = recipient(source, j)
    const hpBefore = api.custom.hpRatio ?? 1
    const energyBefore = api.unit.energy
    const maxHp = hit.maxHp ?? api.stats().hp
    const track = ctx.hasCorrosion && !hit.indirect
    const pending = track ? corroded(api.custom) : 0
    if (track) {
      hit.directId = primary.corrosionId ?? primary.id
      hit.directPhase = primary.phase
    }
    applyLoss(api, hit, !hit.indirect)
    let cost = 0
    if (track && primary.id === 403301005) {
      // The surge pays a second HP cost. This is not damage or a
      // second attack. The enemy script explicitly leaves at least 1 HP.
      const hp = api.custom.hpRatio ?? 1
      const ratio = Math.min(skillInfo(primary.id).params[1], hp - 1 / maxHp)
      if (ratio > 1e-10) {
        primeCorrosion(api.custom)
        if (api.master) drainSprite(api.master, api.target, ratio)
        else consumeHp(api, j, ratio, false, { indirect: true })
        cost = ratio * maxHp
      }
    }
    const outstanding = track ? corroded(api.custom) : 0
    if (hit.bonus === 'burn') {
      if (api.custom.threats) delete api.custom.threats.burn
      delete api.custom.samBurn
    }
    const regeneration = hit.indirect ? null : attackEnergy(st, ctx, j, hit.energy ?? 0)
    const direct = !hit.indirect && api.custom.hpRatio !== 0
    if (hit.woke) delete api.custom.threats.sleep
    const effects = []
    if (direct) {
      if (api.custom.threats?.entangle) amplifyEntangle(api)
      const upgrade = afterStruck(api, j, primary)
      if (upgrade) effects.push(upgrade)
      if (primary.bliss) effects.push(...joyEffect(api, primary, j))
      if (primary.spiral) {
        const consumed = spiral(api, primary)
        if (consumed) effects.push(consumed)
      }
      if (
        primary.effect &&
        (!primary.effectTargets || primary.effectTargets.includes(j)) &&
        (!primary.effect.markedOnly || api.custom.hearseSign)
      )
        effects.push(...inflict(api, primary, order === 0, hit.count))
    }
    const antinomy = primary.release && direct && grantAntinomy(api)
    const receipt = {
      ...identityOf(api),
      ...(hit.bonus && { bonus: hit.bonus }),
      ...(antinomy && { antinomy }),
      hpBefore,
      maxHp,
      ...(track && (pending !== outstanding || cost || hit.corrosion)
        ? {
            corrosion: {
              before: pending,
              after: outstanding,
              cost,
              ...(hit.corrosion ? { extra: hit.corrosion } : {}),
            },
          }
        : {}),
      ...(hit.damage ? { damage: hit.damage } : {}),
      ...(hit.indirect ? { indirect: true } : {}),
      hpAfter: api.custom.hpRatio ?? 1,
      ...(regeneration ? { regeneration } : {}),
      ...(hit.woke && { woke: true }),
      ...(effects.length ? { effects } : {}),
      energyBefore,
      energyAfter: api.unit.energy,
      ...(primary.burn && direct ? { burn: applyEnemyDot(api, 'samBurn') } : {}),
      ...(primary.windShear && direct
        ? { windShear: applyEnemyDot(api, 'windShear', primary.position) }
        : {}),
    }
    dismissIfDefeated(api)
    return receipt
  })
  if (primary.id === 403303004) {
    absorbCorroded(ctx, st)
    for (const receipt of receipts) if (receipt.corrosion) receipt.corrosion.after = 0
  }
  // Resolve the mark after every primary target has received energy.
  // It can drain that energy and cause damage, including redirected damage.
  // It cannot count as another incoming attack.
  let victims = receipts
  if (ctx.hasMarks) {
    for (const [n, receipt] of receipts.entries()) {
      if (receipt.indirect || receipt.owner || receipt.damage?.lethal) continue
      const api = source.forUnit(packets[n].index)
      const beforeMark = api.unit.energy
      const mark = applyMark(api, primary, specialResources.has(api.member.charId))
      if (!mark) continue
      receipt.mark = mark
      if (mark.damage) {
        mark.charId = receipt.charId
        mark.maxHp = receipt.maxHp
        if (victims === receipts) victims = receipts.slice()
        victims.push(mark, ...(mark.transfers ?? []))
      }
      if (mark.damage) receipt.hpAfter = api.custom.hpRatio ?? 1
      // A mark with no drain must preserve the original packet snapshot.
      // Allies and their memosprites share a gauge, so a second packet
      // may already have added Energy before an actual drain resolves.
      if (mark.drained) {
        const shared = beforeMark - receipt.energyAfter
        if (shared) mark.shared = shared
        receipt.energyAfter = api.unit.energy
      }
    }
  }
  resolveKnockdowns(source, victims)
  return receipts
}

function tickDots(st, ctx, positions) {
  const en = st.enemy
  for (var k = 0; k < en.dots.length; k++) {
    var d = en.dots[k]
    const position = d.position ?? d.hit?.position ?? 0
    if (!positions.includes(position)) continue
    var m = ctx.members[d.owner]
    var rs = m.skills[d.skillSlot]
    var h = d.hit || (rs && rs.hits[d.hitIdx])
    if (!h) continue
    if (d.position != null && h.position == null) h = { ...h, position }
    var entry = {
      position,
      av: round2(st.av),
      actor: m.name,
      charId: m.charId,
      action: 'DoT',
      skillName: d.name + '（持续伤害）',
      damage: 0,
      sp: st.sp,
      hits: [],
      buffs: [],
    }
    var r = hitDamage(st, ctx, d.owner, h, 0)
    var dmg = r.total
    var hr = callHook(ctx, d.owner, 'onHit', st, { hit: h, result: r, dot: true })
    if (typeof hr === 'number' && isFinite(hr)) dmg = hr
    if (st.rng) dmg = sampleHit(st, ctx, d.owner, r, dmg)
    if (ctx.adjustDamage) dmg = adjustDamage(st, ctx, 'dot', dmg, h, r, entry)
    addDamage(st, ctx, d.owner, 'dot', dmg, h, r)
    entry.damage = dmg
    entry.hits.push({
      charId: m.charId,
      position: h.position,
      positions: r.positions,
      portions: r.portions,
      element: h.element || m.element,
      type: 'dot',
      factors: r.factors,
      target: h.target + (r.targets > 1 ? '×' + r.targets : ''),
      dmg: dmg,
      note: 'DoT',
    })
    if (dmg > 0)
      for (let j = 0; j < ctx.members.length; j++)
        callHook(ctx, j, 'onDotDamage', st, { actor: d.owner, hit: h, result: r, dot: d, entry })
    entry.energy = round1(st.units[d.owner].energy)
    finishEvent(st, ctx, entry)
    d.remaining -= 1
  }
  en.dots = en.dots.filter(
    (d) => d.remaining > 0 || !!targetAt(st, d.position ?? d.hit?.position ?? 0).defeat,
  )
}
function enemyTurn(st, ctx, primary) {
  const en = st.enemy
  // WithHearse.OnPhase1 adds InTurn before DoT, and the action without
  // OneMore removes it before the second attack. The carrier reads it
  // during a bar change, even in the middle of a counterattack.
  if (primary && ctx.enemyCfg.nextPhase === 'legion' && !en.phase) en.nikadorInTurn = true
  if (ctx.enemyCfg.reinforcements) st._ticking = true
  const positions = primary ? [0] : []
  // Skill12 grants the new minions their status. Resolve the summoner
  // first when it and the first blade both have a zero-length delay.
  if (!(primary && en.zandarSwitches % 2 === 1 && !en.zandarStorm))
    for (const side of en.sides) if (side.nextAv <= st.av + 1e-9) positions.push(side.position)
  // A simultaneous attack can break or defeat the next actor or fill a
  // gauge. Return to the scheduler between actors at the same timestamp.
  if (ctx.individualAttacks) positions.length = 1
  const acting = positions[0]
  const restored = potentialHeal(ctx, targetAt(st, acting), acting)
  const scripted = ctx.individualAttacks && knownAttack(ctx.foes[acting].cfg.attackId)
  for (const p of positions) {
    const current = targetAt(st, p)
    current.turns++
    current.inTurn = true
    const extra = extraState(st, p)
    const effect = extra.breakControl
    if (effect && tickControl(st, hookApi(st, ctx, effect.owner), p)) extra.skipFrozenTurn = true
  }
  if (ctx.hasAllies)
    for (const p of positions) {
      const soda = tickSoda(st, ctx, p, enemyBag)
      if (soda)
        finishEvent(st, ctx, {
          av: round2(st.av),
          actor: ctx.foes[p].cfg.name,
          position: p,
          charId: null,
          action: 'environment',
          skillName: 'Кровотечение от гончей',
          environment: soda,
          damage: 0,
          hits: [],
        })
    }
  tickDots(st, ctx, positions)
  const enemyEntry = {
    av: round2(st.av),
    ...(restored ? { potentialHeal: restored } : {}),
    actor: ctx.foes[acting].cfg.name || '敌人',
    ...(scripted ? { position: acting } : {}),
    charId: null,
    action: 'enemy',
    damage: 0,
    energy: 0,
    hits: [],
  }
  for (const m of ctx.members) {
    if (primary) callHook(ctx, m.idx, 'onEnemyTurn', st, { entry: enemyEntry, positions })
    callHook(ctx, m.idx, 'onTargetTurn', st, { entry: enemyEntry, positions })
  }
  // A turn can tick DoTs but never reach the action phase. A normal
  // recovery can act immediately. Incoming damage is an independent option.
  const actions = []
  const finish = []
  let next = null
  for (const position of positions) {
    const side = targetAt(st, position)
    if (side.defeat) continue
    const wasBroken = side.broken
    const result = recover(st, ctx, side, position)
    const { note, frozen, delayed } = result
    if (side.hypeEnjoy && !delayed && !side.defeat && enjoyed(st, ctx, position, enemyEntry))
      extraState(st, position).skipControlledTurn = true
    if (
      !side.defeat &&
      !delayed &&
      !frozen &&
      !ctx.enemyCfg.alwaysBroken &&
      !extraState(st, position).skipControlledTurn
    )
      actions.push(position)
    if (!position || scripted) {
      next = { ...result, wasBroken }
      continue
    }
    if (
      wasBroken ||
      frozen ||
      ctx.foes[position].cfg.initialAVRatio != null ||
      ctx.foes[position].cfg.protection
    )
      finishEvent(st, ctx, { ...enemyEntry, position, skillName: note, frozen, checks: undefined, hits: [] })
    if (!side.defeat) finish.push(position)
  }
  if (actions.length)
    for (const m of ctx.members)
      callHook(ctx, m.idx, 'onTargetAction', st, { entry: enemyEntry, positions: actions })
  if (scripted) {
    plannedTurn(st, ctx, enemyEntry, next, actions.includes(acting))
    return
  }
  for (const p of finish) finishEnemyTurn(st, ctx, targetAt(st, p), p, actions.includes(p))
  const defeated = !!en.defeat
  const skipped = !primary || defeated
  if (ctx.enemyCfg.reinforcements) {
    delete st._ticking
    if (skipped && enemyEntry.checks?.length) finishEvent(st, ctx, { ...enemyEntry, position: positions[0] })
    settle(st, ctx)
    if (skipped || cleared(st, ctx)) return
    // A neighbour's DoT can move the previous focus out of the centre.
    // It has already recovered. The new focus has no turn to borrow.
    if (en !== st.enemy) {
      finishEnemyTurn(st, ctx, en, en.position, actions.includes(0))
      return
    }
  }
  if (skipped) {
    if (enemyEntry.checks?.length) finishEvent(st, ctx, { ...enemyEntry, position: positions[0] })
    return
  }
  const { note, delayed, frozen } = next
  incomingTurn(st, ctx, enemyEntry, note, delayed, frozen)
}

// The conductor forces a reset after the joint hit. This is a recovery
// attempt for Ruan Mei, but it must never grant an extra enemy turn.
function resetVoices(st, ctx, entry) {
  const positions = st.enemy.sides.filter((en) => en.broken).map((en) => en.position)
  const mei = ctx.members.find((m) => m.charId === '1303')
  if (mei && positions.length) callHook(ctx, mei.idx, 'onTargetTurn', st, { positions, entry })
  for (const en of st.enemy.sides) {
    const p = en.position
    if (en.broken) recover(st, ctx, en, p, true)
    en.toughness = ctx.foes[p].total
    delete en.rmSpent
  }
}
function recover(st, ctx, en, position, forced = false) {
  const extra = extraState(st, position)
  const frozen = !forced && !!extra.skipFrozenTurn
  if (!forced) delete extra.skipFrozenTurn
  var note = '敌人回合'
  var delayed = false
  if (en.broken) {
    // 「尝试从弱点击破状态恢复时」触发器（如阮•梅【残梅绽】）：延长击破并造成击破伤害，每次击破只触发一次
    var trg = (en.triggers || []).filter(function (t) {
      return !t.used
    })
    if (trg.length) {
      for (var q = 0; q < trg.length; q++) {
        var t = trg[q]
        var om = ctx.members[t.owner]
        var th = om.skills[t.slot] && om.skills[t.slot].hits[t.hitIdx]
        if (!th) continue
        var hh = Object.assign({}, th, { _instant: true, element: om.element, position })
        var e2 = {
          position,
          av: round2(st.av),
          actor: om.name,
          charId: om.charId,
          action: 'trigger',
          skillName: t.name + '（击破恢复时）',
          damage: 0,
          sp: st.sp,
          energy: round1(st.units[t.owner].energy),
          hits: [],
          buffs: [],
        }
        dealHits(st, ctx, t.owner, [hh], e2)
        finishEvent(st, ctx, e2)
        var be = combatStats(st, ctx, t.owner).breakEffect
        en.nextAv = (forced ? en.nextAv : st.av) + (10000 / en.spdCur) * (0.1 + 0.2 * be)
        t.used = true
      }
      delayed = true
      note = '击破状态被延长'
    }
    if (!delayed || forced) {
      en.broken = false
      if (en.samWindow) en.samWindow = false
      if (en.swarmWindow) en.swarmWindow = false
      en.debuffs = en.debuffs.filter((b) => !b.untilRecovery)
      en.toughness = ctx.foes[position].total
      if (st.shared.exoMax) extra.exo = 0
      ;(en.triggers || []).forEach(function (t) {
        t.used = false
      })
      note = '敌人从击破中恢复'
    }
  }
  // Schedule the next turn before retaliation: a counter may immediately break
  // the attacker again. Delays and SPD changes must survive this turn.
  if (!delayed && !forced) en.nextAv = st.av + (frozen ? 5000 : 10000) / en.spdCur
  return { note, delayed, frozen }
}

// The named Hall controllers schedule skills by the AI's SkillXX, not
// the last two digits of the skill ID. Only a real hit uses SPHitBase.
// A preparation or a manual control packet must not inherit its credit.
function takeBossAction(st, ctx, entry, attackId, slot, hit, phase) {
  const id = bossSkill(attackId, slot)
  const { name, energy } = skillInfo(id)
  if (!hit || ctx.enemyCfg.incoming) return takeEnemyAction(st, ctx, entry, phase ?? name, false, false, hit)
  const { target, scale, adjacent, bounces, maxHpRatio, split } = hit
  entry.enemyMove = {
    id,
    attackId,
    target,
    strength: ctx.enemyCfg.scriptAttack,
    energy,
    ...(scale != null && { scale }),
    ...(adjacent != null && { adjacent }),
    ...(bounces && { bounces }),
    ...(maxHpRatio != null && { hpScale: maxHpRatio }),
    ...(split && { split }),
  }
  const label = phase ? phase + ' · ' + name : name
  return takeEnemyAction(st, ctx, entry, label, false, false, { ...hit, id, energy })
}
function takeEnemyAction(st, ctx, enemyEntry, note, frozen, controlled, hit) {
  const friendly = !!enemyEntry.enemyMove?.charmed
  if (!frozen && !controlled && !friendly)
    for (let j = 0; j < ctx.members.length; j++)
      callHook(ctx, j, 'onEnemyActionStart', st, { entry: enemyEntry })
  const en = targetAt(st, hit?.position ?? enemyEntry.position)
  const { targets: recipients, targeting, counts } = hit ? chooseTargets(st, ctx, hit) : {}
  // Kafka marks only Shock already present on a recipient. The new
  // application on a neighbour cannot be detonated by this same action.
  const shocked = hit?.shockTrigger ? recipients.filter((i) => statusOf(st, ctx, i).threats?.shock) : []
  if (hit?.id === 200401002 && !shocked.includes(recipients[0])) delete hit.effect
  if (hit?.fish) hit.effectTargets = fishTargets(st, ctx, hit, recipients)
  const targets = recipients?.filter((i) => !isSpirit(i))
  if (!friendly)
    for (const i of targets ?? [])
      callHook(ctx, i, 'onBeforeEnemyAttack', st, {
        entry: enemyEntry,
        attacker: hit.position ?? enemyEntry.position ?? 0,
      })
  const shieldedBefore = recipients?.filter((i) =>
    buffsOf(st, ctx, i).some((b) => b.stat === 'shield' || b.key === 'avent:wager'),
  )
  const wagerBefore = shieldedBefore?.filter((i) => buffsOf(st, ctx, i).some((b) => b.key === 'avent:wager'))
  const packets = hit ? damagePlan(hookApi(st, ctx, ownerOf(recipients[0])), recipients, hit, counts) : []
  if (hit && enemyEntry.enemyMove?.attackId === 8003050)
    registerWind(st, ctx, en, enemyEntry.enemyMove, recipients)
  const incoming = hit ? receiveHit(st, ctx, packets, hit) : undefined
  if (hit?.id === 300302001 || hit?.id === 300302002) {
    const splash = reflectDrink(st, ctx, hit.position, hit, packets, enemyBag)
    if (splash) enemyEntry.environment = splash
  }
  if (enemyEntry.hearse) releaseOwners(st, ctx)
  if (enemyEntry.nikador) afterNikadorHit(st, ctx, enemyEntry, targets)
  Object.assign(enemyEntry, {
    incoming,
    targeting,
    frozen,
    controlled,
    skillName: note,
    sp: st.sp,
    buffs: en.debuffs.map((b) => b.label + (b.remaining != null ? '(' + b.remaining + ')' : '')),
  })
  // Finite encounters log a remapped copy. Attach late rolls such as
  // Trend to the logged entry, just like the incoming damage.
  if (ctx.hasBeacon && !friendly && incoming?.length) feedBeacon(st, ctx, enemyEntry)
  if (ctx.hasLycan && !friendly && incoming?.length) lycanAttack(st, ctx, enemyEntry)
  const receipt = finishEvent(st, ctx, enemyEntry)
  if (hit) {
    for (const seat of shocked) {
      const threats = statusOf(st, ctx, seat)?.threats
      if (threats?.shock)
        tickIncoming(recipient(hookApi(st, ctx, 0), seat), 'shock', threats, 'affliction', 1, true)
    }
    for (const packet of packets)
      if (packet.woke && !isSpirit(packet.index)) controlReleased(hookApi(st, ctx, packet.index))
    if (ctx.hasKafka) pursuit(st, ctx, hit, recipients[0])
    const losses = targets.map((i) => packets[recipients.indexOf(i)].ratio)
    if (!friendly) for (const j of targets) incomingGear(hookApi(st, ctx, j))
    for (let j = 0; !friendly && j < ctx.members.length && !cleared(st, ctx); j++)
      callHook(ctx, j, 'onEnemyAttack', st, {
        targets,
        recipients,
        shieldedBefore,
        wagerBefore,
        attacker: hit.position ?? 0,
        calculated: hit.scale != null || hit.rawDamage != null || hit.maxHpRatio != null,
        hpLoss: losses[targets.indexOf(j)] ?? losses[0],
        primaryLoss: losses[0],
        adjacentLoss: losses[1],
        losses,
        entry: receipt,
      })
    // Include immediate gear, talent and counter gains in the reading just
    // before an Ult can be queued. Direct hit credit stays separately auditable.
    for (const [k, packet] of packets.entries()) {
      if (!packet.indirect) incoming[k].energyAfterReactions = st.units[ownerOf(packet.index)].energy
    }
    return { focus: recipients[0], shielded: shieldedBefore.includes(recipients[0]) }
  }
}
function extraEnemyAction(st, previous) {
  return {
    av: round2(st.av),
    actor: previous.actor,
    ...(previous.position != null ? { position: previous.position } : {}),
    extraAction: true,
    charId: null,
    action: 'enemy',
    damage: 0,
    energy: 0,
    hits: [],
  }
}
// After a complete enemy skill (not a bounce) the newly charged Ultimate
// may resolve. Re-check the attacking creature and the active formation:
// the Ultimate can clear the wave, break the boss, or cause a phase change.
function betweenActions(st, ctx, en, alive) {
  delete st._ticking
  settle(st, ctx)
  if (!alive() || en.broken) return false
  fireAsapUlts(st, ctx)
  return alive() && !en.broken && !frozenAt(st, en.position ?? 0)
}
function plannedTurn(st, ctx, entry, recovery, acted) {
  const position = entry.position
  const en = targetAt(st, position)
  const generation = en.defeats
  const phase = en.phase
  const extra = extraState(st, position)
  const controlled = !!extra.skipControlledTurn
  delete extra.skipControlledTurn
  const alive = () =>
    !en.defeat &&
    generation === en.defeats &&
    phase === en.phase &&
    !cleared(st, ctx) &&
    targetAt(st, en.position ?? 0) === en
  if (!recovery || en.defeat) {
    // Lethal DoT or a reaction during the turn-start hooks.
    if (entry.checks?.length || entry.potentialHeal) finishEvent(st, ctx, entry)
  } else if (!acted) {
    takeEnemyAction(st, ctx, entry, recovery.note, recovery.frozen, controlled)
  } else {
    if (recovery.wasBroken) entry.recovered = true
    if (en.zandarSwitches % 2 === 1) en.zandarStorm = true
    const foe = ctx.foes[position].cfg
    const cursor = en.attackTurn ?? 0
    let plan = planTurn(en, foe)
    if (ctx.hasStatues) plan = statuePlan(st, ctx, position, plan)
    if (ctx.summons?.kind === 'branches') plan = twigPlan(st, ctx, plan)
    if (foe.attackId === 4033010) plan = daemonPlan(en)
    if (foe.attackId === 4033020) plan = duelPlan(st, en, plan)
    if (foe.attackId === 2033010) plan = lycanPlan(st, ctx, position, plan)
    if (foe.attackId === 3003010) plan = ovenPlan(st, ctx, position, plan)
    if (plan[0]?.needsDot && !activeDots(st, ctx)) {
      en.attackTurn = 0
      plan = [{ id: 300305001, target: 'prepare', curse: 'aggro', choose: true, effect: plan[0].effect }]
    }
    const support = renewSupport(st, ctx, position)
    const steps = support
      ? [support]
      : ctx.enemyCount >= 5 && plan[0]?.summon === 'soldiers'
        ? plan.slice(1)
        : plan
    let covered = false
    let previous
    for (const [index, step] of steps.entries()) {
      if (step.ifUnshielded && (!previous || previous.shielded)) continue
      if (index) {
        // A counter may have promoted a neighbour, replaced the attacker
        // or changed phase. Never borrow that unit's second action.
        if (!betweenActions(st, ctx, en, alive)) {
          restartPair()
          return finishPlanned()
        }
        // A duelist can win outright with an inserted Ultimate while the
        // champion still has HP and toughness. The challenge has ended.
        if (step.id === 403302003 && !en.duelHaste) break
        if (ctx.enemyCfg.reinforcements) st._ticking = true
      }
      const action = index ? extraEnemyAction(st, entry) : entry
      action.position = en.position ?? 0
      const choice =
        step.advanceAlly && ctx.enemyCount === 1
          ? { id: 404401004, bounces: 10 }
          : mandated(st, ctx, en, step)
      let move = foe.attackId === 8003050 ? windSkill(st, ctx, action.position, choice) : choice
      if (ctx.summons?.kind === 'arm') move = armStep(st, ctx, action.position, choice)
      if (ctx.hasAllies) move = allyStep(st, ctx, action.position, move)
      if (ctx.escorts) move = escortStep(st, ctx, action.position, move)
      if (ctx.hasVessels && foe.attackId === 4034010) {
        move = vesselStep(st, ctx, action.position, move)
        if (move.vessels) action.vessels = move.vessels
      }
      if (ctx.hasBrood && (foe.attackId === 4053020 || foe.attackId === 4052020)) {
        move = broodStep(st, ctx, action.position, move)
        if (move.brood) action.brood = move.brood
      }
      if (ctx.hasDream && foe.attackId === 3014020) {
        move = dreamStep(st, ctx, action.position, move)
        if (move.dream) action.dream = prepareDream(st, ctx, move)
        if (action.dream?.kind === 'night') {
          action.dream.energy = []
          for (const m of ctx.members) nightEnergy(st, ctx, m, action.dream.energy)
        }
      }
      // The first strike can elicit the sixth counter and free the victim.
      if (foe.attackId === 5023020 && index) move = devourPlan(st, ctx, action.position, [steps[0], move])[1]
      if ((move.id ?? move) === 403203001 && en.vengeance) move = vengeance(st, ctx, action.position)
      if (foe.attackId === 4033010) move = absorbFilth(ctx, st, en, daemonStep(en, index))
      if (move.choir && en.poolDamage != null) move = perform(st, move, action)
      const hit = enemyAction(st, ctx, action.position, move, action)
      if (action.enemyMove.id === 501301005)
        hypeAction(hookApi(st, ctx, 0), action.position, action, refreshEnemySpeed, enemyBag)
      if (action.enemyMove.id === 403302002)
        challenge(hookApi(st, ctx, en.aim), action.position, action, refreshEnemySpeed)
      if (en.duelHaste) enemyMorale(st, action.position, hit, action)
      if (foe.attackId === 4033010) filthReceipt(en, move, action.enemyMove)
      if (foe.attackId === 5023020) devourAction(hookApi(st, ctx, 0), action.position, move, action)
      if (action.singers != null) action.enemyMove.singers = action.singers
      if (en.riding && !index) action.enemyMove.stormride = true
      if (move.soda) action.enemyMove.soda = move.soda
      if (step.oven) ovenAction(st, ctx, action, step)
      if (action.enemyMove.id === 201301002) dread(en, action)
      if (en.sanctionTurns) action.enemyMove.sanction = en.sanctionTurns
      if (move.domination) dominate(hookApi(st, ctx, 0), action)
      if (move.curse) statusAction(hookApi(st, ctx, 0), move, action)
      if (hit && step.highest) hit.highest = step.highest
      if (move.followFocus && previous) hit.locked = previous.focus
      if (step.buff === 'heat') refreshEnemySpeed(st, ctx, action.position)
      previous = takeEnemyAction(st, ctx, action, action.skillName, false, false, hit)
      if (foe.attackId === 4033030 && previous && ctx.escorts) {
        for (const q of queueArchers(st, ctx, action.position)) {
          const archer = ctx.foes[q].cfg
          const response = extraEnemyAction(st, { actor: archer.name, position: q })
          const shot = enemyAction(st, ctx, q, enemyPlans[archer.attackId].retaliate, response)
          takeEnemyAction(st, ctx, response, response.skillName, false, false, shot)
        }
      }
      if ((move.id === 302501006 || move.id === 302501007) && en.poolDamage != null && !en.defeat)
        resetVoices(st, ctx, action)
      if (move.detonate) detonateStatuses(hookApi(st, ctx, 0), move.detonate, tickIncoming)
      if (!covered && previous && !en.defeat) {
        const guard = coverAttack(st, ctx, action.position)
        if (guard) {
          covered = true
          const { q, step: assist, supporting } = guard
          const response = extraEnemyAction(st, entry)
          response.position = q
          response.actor = ctx.foes[q].cfg.name
          const bonus = enemyAction(st, ctx, q, assist, response)
          response.enemyMove.helping = supporting
          bonus.locked = previous.focus
          takeEnemyAction(st, ctx, response, response.skillName, false, false, bonus)
        }
      }
      if (move.explode && !en.defeat) {
        lostArm(st, ctx, action.position)
        markDepartures(st, [action.position])
      }
      if (ctx.escorts) markDepartures(st, escortLeaving(st, ctx))
      if (move.summon && !en.defeat) {
        summonAfterMove(st, ctx, action.position, move)
      }
      if (en.defeat || en.broken || cleared(st, ctx)) {
        if (!index) restartPair()
        break
      }
    }
    // MMonster_W3_Sunday_00_RemoveOneMore only rewinds flags 2,4,6
    // (first action completed, second action cancelled by a break).
    function restartPair() {
      if (foe.attackId === 3025010 && en.broken && alive()) en.attackTurn = cursor
    }
  }
  finishPlanned()
  function finishPlanned() {
    delete st._ticking
    settle(st, ctx)
    if (!alive()) return
    for (const member of ctx.members) {
      callHook(ctx, member.idx, 'onEnemyTurnEnd', st, { enemyActed: acted, attacker: en.position ?? 0 })
      if (!alive()) return
    }
    if (acted && en.pursued) delete en.pursued
    if (acted && en.sanctionTurns) discharge(st, ctx, en, refreshEnemySpeed)
    if (ctx.hasAllies) ride(st, en, acted)
    finishEnemyTurn(st, ctx, en, en.position ?? 0, acted)
  }
}

function incomingTurn(st, ctx, enemyEntry, note, delayed, frozen) {
  const en = st.enemy
  const generation = en.defeats,
    phase = en.phase
  const alive = () =>
    !en.defeat && en === st.enemy && generation === en.defeats && phase === en.phase && !cleared(st, ctx)
  function canContinue() {
    return !automatic(ctx.enemyCfg) || betweenActions(st, ctx, en, alive)
  }
  const controlled = !!st.shared.skipControlledTurn
  delete st.shared.skipControlledTurn
  const acts = !controlled && !frozen && !delayed && !ctx.enemyCfg.alwaysBroken
  if (acts && en.zandarSwitches % 2 === 1) en.zandarStorm = true
  const manual = acts && ctx.enemyCfg.incoming
  const script = acts && !manual && ctx.enemyCfg.attacks !== 'off' && ctx.enemyCfg.scriptAttack
  if (acts && en.replication) {
    // One regular turn contains two actions. An intervening counter
    // can remove stings, cancel enhancement or break the boss.
    const first = script && en.charges < 5 ? en.nextPair : undefined
    if (first) {
      enemyEntry.swarm = { ...swarmInfo(st, ctx), attack: first }
      takeBossAction(st, ctx, enemyEntry, 3024030, first, swarmHit(en, first))
    }
    if ((!first || canContinue()) && en.replication && !en.broken && alive()) {
      const action = first ? extraEnemyAction(st, enemyEntry) : enemyEntry
      const swarm = swarmTurn(st, ctx, refreshEnemySpeed)
      const hit = script ? swarmHit(en, swarm.skill) : manual
      action.swarm = script && hit ? { ...swarm, attack: swarm.skill } : swarm
      takeBossAction(st, ctx, action, 3024030, swarm.skill, hit)
    }
  } else if (script && shouldReplicate(st, ctx)) {
    enemyEntry.swarm = { ...swarmInfo(st, ctx), attack: 1 }
    takeBossAction(st, ctx, enemyEntry, 3024030, 1, swarmHit(en, 1))
    canContinue()
  } else if (
    script &&
    ctx.enemyCfg.attacks === 'auto' &&
    ctx.enemyCfg.behavior === 'swarm' &&
    !ctx.enemyCfg.defeatAll &&
    ctx.enemyCount === 1
  ) {
    // Fixed target practice keeps the opening strike and leaves out
    // replication. There are no stings, charges, or nemesis on this bar.
    enemyEntry.swarm = { ...swarmInfo(st, ctx), attack: 1 }
    takeBossAction(st, ctx, enemyEntry, 3024030, 1, swarmHit(en, 1))
  } else if (script && scriptedLegion(ctx)) {
    for (const first of [true, false]) {
      if (!first) {
        if (!canContinue()) break
        delete en.nikadorInTurn
      }
      const id = nextNikador(en, first)
      const action = first ? enemyEntry : extraEnemyAction(st, enemyEntry)
      action.nikador = id
      takeBossAction(st, ctx, action, 4014012, id, nikadorHit(st, id, ctx))
      if (en.defeat || generation !== en.defeats || phase !== en.phase || cleared(st, ctx)) return
      if (en.broken) break
    }
  } else if (acts && scriptedSam(ctx)) {
    const skills = samTurn(st)
    if (skills[0] === 4) refreshEnemySpeed(st, ctx)
    const split = script && skills[0] !== 4 && skills.length > 1
    // Two attacks in one turn. Resolve the counter queue from the first
    // before paying HP for the second. DoTs/debuff clocks tick only once.
    for (const [i, part] of (split ? skills.map((id) => [id]) : [skills]).entries()) {
      if (i && !canContinue()) break
      const action = i ? extraEnemyAction(st, enemyEntry) : enemyEntry
      paySamHP(st, ctx, part)
      action.sam = { skills: part }
      const hit = script ? samHit(part.at(-1), !!en.samEnergy) : manual
      const label = part[0] === 4 ? 'Вторичное сгорание' : en.samEnergy ? 'Горение' : 'Стойкость защищена'
      takeBossAction(st, ctx, action, 3024020, part.at(-1), hit, label)
      if (en.defeat || generation !== en.defeats || phase !== en.phase || cleared(st, ctx)) return
      if (en.broken) break
    }
  } else takeEnemyAction(st, ctx, enemyEntry, note, frozen, controlled, manual)
  delete en.nikadorInTurn
  // A counter can clear the goal by killing a neighbour while the attacker survives.
  if (en.defeat || generation !== en.defeats || phase !== en.phase || cleared(st, ctx)) return
  for (let j = 0; j < ctx.members.length; j++) {
    callHook(ctx, j, 'onEnemyTurnEnd', st, { enemyActed: acts })
    if (en.defeat || generation !== en.defeats || phase !== en.phase || cleared(st, ctx)) return
  }
  finishEnemyTurn(st, ctx, en, en.position ?? 0, acts)
  if (acts && shouldReplicate(st, ctx)) {
    const change = replicate(st, ctx)
    refreshEnemySpeed(st, ctx)
    change.swarm = swarmInfo(st, ctx)
    followerEvent(st, ctx, change)
  }
  if (acts && ctx.legion) {
    if (script && automatic(ctx.enemyCfg)) {
      fireAsapUlts(st, ctx)
      if (!alive()) return
    }
    const change = carrierTurn(st, ctx)
    if (!change) return
    if (change.hearse) {
      refreshEnemySpeed(st, ctx)
      for (const m of ctx.members) callHook(ctx, m.idx, 'onFormationChange', st, {})
      const action = extraEnemyAction(st, enemyEntry)
      action.hearse = change.hearse
      takeBossAction(st, ctx, action, 4014020, 3, {
        target: 'all',
        maxHpRatio: change.hearse.ratio,
        ...(automatic(ctx.enemyCfg) && {
          selected: ctx.members.map((m) => m.idx),
          position: 0,
          effect: { kind: 'imprisonment', turns: 1, delay: 0.3, amount: 0, chance: 1.5, markedOnly: true },
        }),
      })
      return
    }
    const incoming = st.enemy.sides.map((en) => en.position)
    for (const m of ctx.members) {
      for (const position of incoming)
        callHook(ctx, m.idx, 'onReinforcement', st, { position, defeated: incoming, summoned: true })
      callHook(ctx, m.idx, 'onFormationChange', st, {})
    }
    finishEvent(st, ctx, {
      av: st.av,
      actor: ctx.foes[0].cfg.name,
      charId: null,
      action: 'summon',
      skillName: 'Призыв копий',
      position: 0,
      hits: [],
      damage: 0,
      ...change,
    })
  }
}

function finishEnemyTurn(st, ctx, en, position, acted) {
  if (ctx.hasStatues && acted) tickStatue(en)
  if (!acted && en.vengeance) delete en.vengeance
  if (en.windUntil != null && en.turns >= en.windUntil) clearWind(en)
  if (en.beaconFallen) en.beaconFallen--
  if (en.leafTurns && !--en.leafTurns) delete en.leafBonus
  if (en.minion === 'sting' && acted && st.enemy.replication && !en.defeat) {
    const swarm = stingAction(st, ctx, en, refreshEnemySpeed)
    const action = {
      av: st.av,
      position,
      action: 'sting',
      actor: ctx.foes[position].cfg.name,
      skillName: 'Шорох крыльев',
      charId: null,
      damage: 0,
      hits: [],
      swarm,
    }
    if (ctx.enemyCfg.attacks !== 'off' && ctx.enemyCfg.scriptAttack && !ctx.enemyCfg.incoming) {
      takeBossAction(st, ctx, action, 8022012, 1, {
        position,
        marked: st.enemy.nemesis,
        target: 'aggro',
        scale: 2,
        windShear: true,
      })
      for (const m of ctx.members)
        if (!cleared(st, ctx))
          callHook(ctx, m.idx, 'onEnemyTurnEnd', st, { enemyActed: true, attacker: position })
    } else finishEvent(st, ctx, action)
  }
  if (en.minion && st.enemy.zandarStorm) {
    const followerCost = tideTurn(st, ctx, en, position, acted)
    if (followerCost)
      finishEvent(st, ctx, {
        av: st.av,
        actor: ctx.foes[position].cfg.name,
        charId: null,
        position,
        action: 'tide',
        skillName: followerCost.extra ? 'Движение шторма' : 'Возмездие правосудия',
        hits: [],
        damage: 0,
        followerCost,
      })
  }
  if (acted && restoreArmor(en, ctx.foes[position].cfg.protection)) {
    finishEvent(st, ctx, {
      av: round2(st.av),
      charId: null,
      position,
      action: 'armor',
      actor: ctx.foes[position].cfg.name,
      skillName: 'Восстановление брони',
      hits: [],
      damage: 0,
    })
  }
  var tb = tickBuffs(en.debuffs, en.turns)
  en.debuffs = tb.list
  if (tb.changed) refreshEnemySpeed(st, ctx, position)
  if (en.hypeHaste) expireHype(st, ctx, en, refreshEnemySpeed)
  en.inTurn = false
}

// ---------------------------------------------------------------------------
// 推进到下一个决策点
// ---------------------------------------------------------------------------
function openingHook(st, ctx, i, hook) {
  const m = ctx.members[i]
  if (!m.hooks[hook]) return
  const entry = {
    av: round2(st.av),
    actor: m.name,
    charId: m.charId,
    action: 'trigger',
    skillName: hook === 'onWaveReady' ? 'Начало волны' : 'Вступление в бой',
    hits: [],
    damage: 0,
    buffs: [],
  }
  callHook(ctx, i, hook, st, { entry })
  if (entry.checks?.length || entry.hits.length || entry.heals?.length) {
    entry.energy = round1(st.units[i].energy)
    finishEvent(st, ctx, entry)
  }
}
export function startBattle(st, ctx) {
  if (ctx.enemyCfg.defeatAll) ctx = combatView(st, ctx)
  const choir = openChoir(st, ctx)
  linkReinforcements(st, ctx)
  if (choir)
    finishEvent(st, ctx, {
      action: 'arrival',
      actor: ctx.foes[0].cfg.name,
      position: 0,
      av: st.av,
      charId: null,
      hits: [],
      damage: 0,
      skillName: choir.skillName,
      arrivals: choir.arrivals,
    })
  for (var i = 0; i < ctx.members.length; i++) fireTriggers(st, ctx, i, 'battleStart')
  for (const member of ctx.members) enterRelics(hookApi(st, ctx, member.idx))
  for (var j = 0; j < ctx.members.length; j++) {
    refreshSpeed(st, ctx, j)
    openingHook(st, ctx, j, 'onBattleStart')
  }
  // Entry casts and heals notify every ally. Initialize all their passive
  // state first, even when the caster is in an earlier slot.
  for (const m of ctx.members) if (!cleared(st, ctx)) openingHook(st, ctx, m.idx, 'onBattleEntry')
  // 战斗开始时 speed 可能变化：以最终速度重新计算首轮行动值
  for (var k = 0; k < ctx.members.length; k++) {
    var u = st.units[k]
    if (u.nextAv > 0 && !u.custom._advanced) u.nextAv = Math.min(u.nextAv, 10000 / u.spdCur)
  }
  if (ctx.battle.startHpPct)
    for (const m of ctx.members) st.units[m.idx].custom.openingHpRatio = st.custom[m.charId].hpRatio ?? 1
  for (var n = 0; n < ctx.members.length && !cleared(st, ctx); n++) openingHook(st, ctx, n, 'onBattleReady')
  for (const m of ctx.members)
    if (m.planar === '325' || m.planar === '329') checkElationGear(hookApi(st, ctx, m.idx), true)
  settle(st, ctx)
  return st
}

function followerEvent(st, ctx, change) {
  const { incoming, ...data } = change
  const positions = incoming.map((x) => x.position)
  linkReinforcements(st, ctx, positions)
  for (const m of ctx.members) {
    for (const position of positions)
      callHook(ctx, m.idx, 'onReinforcement', st, { position, defeated: positions, summoned: true })
    callHook(ctx, m.idx, 'onFormationChange', st, {})
  }
  for (const p of positions) refreshEnemySpeed(st, ctx, p)
  finishEvent(st, ctx, {
    av: st.av,
    actor: ctx.foes[0].cfg.name,
    charId: null,
    action: 'arrival',
    position: 0,
    hits: [],
    damage: 0,
    ...data,
  })
}
function tickIncoming(api, key, pool, action = 'affliction', trigger, keep = false) {
  const { state: st, ctx, member, unit } = api
  const dot = tickEnemyDot(api, key, pool, trigger, keep)
  resolveKnockdowns(api.master ?? api, dot.incoming)
  if (action === 'affliction') dot.kind = key
  const entry = {
    av: st.av,
    actor: member.name,
    charId: api.master?.member.charId ?? member.charId,
    action,
    damage: 0,
    energy: round2(unit.energy),
    hits: [],
    [action]: dot,
  }
  finishEvent(st, ctx, entry)
  for (const receipt of dot.incoming)
    if (!receipt.owner) callHook(ctx, api.findMember(receipt.charId), 'onIncomingDot', st, { dot, entry })
  if (dot.incoming.some((r) => r.hpAfter < r.hpBefore || r.rescue?.dragonLoss > 0))
    for (const m of ctx.members) callHook(ctx, m.idx, 'onTeamDot', st, { dot, entry })
}

// A memosprite can lose its turn or be dismissed by an earlier tick.
// The master's turn and other timers (e.g. a countdown) are untouched.
function skipSpriteTurn(st, ctx, timer) {
  if (!automatic(ctx.enemyCfg)) return false
  const i = timer.owner
  const pet = st.custom[ctx.members[i].charId]?.sprite
  if (!pet || petTimer(pet, i) !== timer.id) return false
  const master = hookApi(st, ctx, i)
  const api = recipient(master, i + 4)
  if (ctx.hasLycan) lycanTurn(api)
  for (const k of ['samBurn', 'windShear']) {
    if (pet[k]) tickIncoming(api, k, pet, k === 'samBurn' ? 'burn' : k)
    if (master.custom.sprite !== pet) return true
  }
  for (const k of Object.keys(pet.threats ?? {})) {
    if ((isPeriodic(k) || k === 'entangle') && pet.threats[k]) tickIncoming(api, k, pet.threats)
    if (master.custom.sprite !== pet) return true
  }
  for (const member of ctx.members)
    if (member.hooks.onSpriteTurnStart)
      callHook(ctx, member.idx, 'onSpriteTurnStart', st, { actor: i, spirit: true })
  releaseImprisonment(pet)
  decayMarkers(pet)
  if (!incapacitated(pet)) return false
  const frozen = !!pet.threats.freeze
  // A spirit has no selectable Basic ATK. Model this control as a
  // missed autonomous action, independent of the master's action.
  if (pet.threats.domination && !lostTurn(pet)) dominatedTurn(api)
  else tickIncoming(api, lostTurn(pet) ?? 'outrage', pet.threats)
  if (frozen) timer.nextAv = Math.max(st.av, timer.nextAv - 5000 / timer.spd)
  if (pet.buffs) pet.buffs = tickBuffs(pet.buffs, 0).list
  return true
}

function decayMarkers(custom) {
  for (const kind of ['reverberation', 'gepardSign'])
    if (custom.threats?.[kind] && !--custom.threats[kind].left) delete custom.threats[kind]
}
function ovenAction(st, ctx, action, step) {
  action.oven = step.oven
  if (step.id === 300301005) detonate(st, ctx, action.position, action)
}

function nightEnergy(st, ctx, m, energy) {
  if (specialResources.has(m.charId) || !(m.energyMax > 0)) return
  const amount = gainEnergy(st, ctx, m.idx, m.energyMax)
  energy.push({ charId: m.charId, amount: round2(amount) })
}
function prepareDream(st, ctx, step) {
  for (const i of step.victims ?? []) {
    if (callHook(ctx, i, 'onAbducted', st, {})) step.dream.reverted = ctx.members[i].charId
  }
  return step.dream
}
function raiseTombs(st, ctx, p, step, empty) {
  return tombSpawn(st, ctx, p, step, empty, combatStats)
}
function summonAfterMove(st, ctx, p, step) {
  const spawn =
    step.summon === 'brood'
      ? broodSpawn
      : step.summon === 'tombs'
        ? raiseTombs
        : step.summon === 'vessels'
          ? vesselSpawn
          : escortSpawn
  const change = ctx.escorts?.[st.field.slots[p]]
    ? invite(st, ctx, p, step, spawn)
    : summonGroup(st, ctx, step, p)
  if (change && step.summon === 'brood') broodArrival(st, ctx, step, change)
  if (change) followerEvent(st, ctx, change)
}
function resolveInsert(st, ctx, rule) {
  const insert = rule(st, ctx)
  if (!insert) return false
  const { p, step } = insert
  const action = extraEnemyAction(st, { actor: ctx.foes[p].cfg.name, position: p })
  if (step.dream) action.dream = prepareDream(st, ctx, step)
  if (step.brood) action.brood = step.brood
  const hit = enemyAction(st, ctx, p, step, action)
  if (step.hype) action.hype = step.hype
  if (step.lycan) {
    action.lycan = step.lycan
    refreshEnemySpeed(st, ctx, p)
  }
  if (step.reload != null) {
    action.enemyMove.reload = step.reload
    hit.effectTargets = step.effectTargets
  }
  if (ctx.enemyCfg.reinforcements) st._ticking = true
  if (step.oven) ovenAction(st, ctx, action, step)
  takeEnemyAction(st, ctx, action, action.skillName, false, false, hit)
  if (step.summon) summonAfterMove(st, ctx, p, step)
  delete st._ticking
  settle(st, ctx)
  return true
}

function dominatedTurn(api) {
  const { state: st, ctx } = api
  const strike = forcedStrike(api)
  if (!strike) return false
  const { p, info, hit } = strike
  const entry = extraEnemyAction(st, { position: p, actor: api.member.name })
  entry.enemyMove = info
  delete entry.extraAction
  takeEnemyAction(st, ctx, entry, 'Подчинение', false, false, hit)
  afterDominatedTurn(api)
  return true
}
function respondToAttack(st, ctx) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (!en.pendingRetaliations || en.broken || en.defeat) continue
    en.pendingRetaliations--
    const foe = ctx.foes[p].cfg
    const action = extraEnemyAction(st, { actor: foe.name, position: p })
    const step = enemyPlans[foe.attackId].retaliate
    const focus = foe.attackId === 2004010 ? pursuitReady(st, ctx, p, en) : undefined
    if (foe.attackId === 2004010 && focus == null) continue
    const hit = enemyAction(
      st,
      ctx,
      p,
      en.leafActor != null ? { ...step, force: en.leafActor } : step,
      action,
    )
    if (focus != null) hit.selected = [focus]
    delete en.leafActor
    if (ctx.enemyCfg.reinforcements) st._ticking = true
    takeEnemyAction(st, ctx, action, action.skillName, false, false, hit)
    delete st._ticking
    return true
  }
  return false
}
function newRound(st, ctx) {
  if (ctx.retaliates) for (let p = 0; p < ctx.enemyCount; p++) targetAt(st, p).attackers = 0
}

export function advance(st, ctx) {
  if (ctx.enemyCfg.defeatAll) ctx = combatView(st, ctx)
  st.pending = null
  var guard = 0
  while (guard++ < 10000) {
    settle(st, ctx)
    if (st.shared.dreamWipe || st.shared.stoppedAt != null) {
      st.done = true
      return st
    }
    if (st.field?.slots.length === 0 && st.reachedAt == null) {
      if (!startNextWave(st, ctx)) {
        st.done = true
        return st
      }
      if (ctx.hasMarks) resetMarks(st)
      if (ctx.summons?.kind === 'zandar') wakeZandar(st.enemy, st.av)
      linkReinforcements(st, ctx)
      for (const m of ctx.members) waveCone(hookApi(st, ctx, m.idx))
      const incoming = ctx.foes.map((_, p) => p)
      for (const m of ctx.members) {
        for (const position of incoming)
          callHook(ctx, m.idx, 'onReinforcement', st, { position, defeated: incoming })
        callHook(ctx, m.idx, 'onFormationChange', st, {})
      }
      for (const m of ctx.members) callHook(ctx, m.idx, 'onWaveStart', st, {})
      for (const p of incoming) refreshEnemySpeed(st, ctx, p)
      finishEvent(st, ctx, {
        av: round2(st.av),
        action: 'wave',
        actor: 'Зал',
        charId: null,
        skillName: 'Вторая волна',
        damage: 0,
        hits: [],
      })
      const choir = openChoir(st, ctx)
      if (choir) followerEvent(st, ctx, choir)
      for (const m of ctx.members) if (!cleared(st, ctx)) openingHook(st, ctx, m.idx, 'onWaveReady')
      continue
    }
    // Resume an interrupted multi-hit action on the new occupants before
    // opening a window for Ultimates and other scheduled extra turns.
    const continuation = st.timers.find((t) => t.data?.continuation && t.nextAv <= st.av)
    if (continuation && !cleared(st, ctx)) {
      callHook(ctx, continuation.owner, 'onTimer', st, { timer: continuation })
      continue
    }
    if (ctx.hasBrood && !cleared(st, ctx) && resolveInsert(st, ctx, insertBrood)) continue
    if (ctx.hasDream && !cleared(st, ctx) && resolveInsert(st, ctx, insertDream)) continue
    if (st.enemy.reversal != null && !cleared(st, ctx) && resolveInsert(st, ctx, insertReversal)) continue
    if (ctx.hasLycan && !cleared(st, ctx) && resolveInsert(st, ctx, insertLycan)) continue
    if (ctx.hasHype && !cleared(st, ctx) && resolveInsert(st, ctx, insertHype)) continue
    if (ctx.hasOven && !cleared(st, ctx) && resolveInsert(st, ctx, insertOven)) continue
    if (ctx.hasGate && !cleared(st, ctx)) admit(st, ctx, refreshEnemySpeed, finishEvent, followerEvent)
    if (st.shared.awakened?.length) {
      const i = st.shared.awakened.shift()
      if (!st.shared.awakened.length) delete st.shared.awakened
      controlReleased(hookApi(st, ctx, i))
      continue
    }
    if (st.shared.freed != null) {
      const i = st.shared.freed
      delete st.shared.freed
      controlReleased(hookApi(st, ctx, i))
      continue
    }
    if (ctx.retaliates && !cleared(st, ctx) && respondToAttack(st, ctx)) continue
    fireAsapUlts(st, ctx)
    if (cleared(st, ctx)) {
      if (st.reachedAt == null) continue
      st.done = true
      return st
    }
    if (st.shared.resurgences?.length && st.shared.territory == null) {
      const unit = st.shared.resurgences.shift()
      st.shared.resurging = true
      // A separate decision, including when the triggering attack happened
      // during someone else's turn. Preserve all scheduled AV and durations.
      const options = actionCandidates(st, ctx, unit).map((action) => ({ action, ults: [] }))
      st.pending = { unit, options }
      return st
    }
    // 找下一个行动者（同 AV 时我方先于敌人、按队伍顺序）
    var best = -1,
      bt = Infinity
    // Territory is driven by a timer. No normal turn can be taken (or
    // offered to search) until that timer restores the allies' clocks.
    if (st.shared.territory == null)
      for (var i = 0; i < st.units.length; i++)
        if (!st.custom[ctx.members[i].charId].abducted && st.units[i].nextAv < bt - 1e-9) {
          bt = st.units[i].nextAv
          best = i
        }
    // 计时单位（api.addTimer）：同 AV 时排在我方之后、敌人之前
    var ti = -1,
      tt = Infinity,
      tms = st.timers || []
    const urgent = (timer) => timer?.id.startsWith('elationExtra:')
    for (var z = 0; z < tms.length; z++) {
      const preempt = Math.abs(tms[z].nextAv - tt) <= 1e-9 && urgent(tms[z]) && !urgent(tms[ti])
      if (tms[z].nextAv < tt - 1e-9 || preempt) {
        tt = tms[z].nextAv
        ti = z
      }
    }
    var timerNext =
      ti >= 0 && (tt < bt - 1e-9 || (urgent(tms[ti]) && tt <= bt + 1e-9)) && tt <= st.enemy.nextAv + 1e-9
    var enemyNext = !timerNext && st.enemy.nextAv < bt - 1e-9
    var t = timerNext ? tt : enemyNext ? st.enemy.nextAv : bt
    let sideTime = Infinity
    for (const side of st.enemy.sides) if (side.nextAv < sideTime) sideTime = side.nextAv
    const sideNext = sideTime < t - 1e-9
    if (sideNext) t = sideTime
    const nextCall = ctx.summons ? creationTime(st) : Infinity
    const calling = nextCall <= t + 1e-9
    if (calling) t = nextCall
    const bonds = ctx.hasFeixiao ? nextFeixiao(st, ctx) : Infinity
    if (bonds <= t + 1e-9) t = Math.max(st.av, bonds)
    const moon = ctx.hasLycan ? nextLycan(st, ctx) : Infinity
    if (moon <= t + 1e-9) t = Math.max(st.av, moon)
    // Our inclusive horizon counts an event at the boundary. In a tie
    // the stage fires before a new action can contribute a basic.
    if (st.echo && st.echo.nextAv <= Math.min(t, ctx.totalAV) + 1e-9) {
      st.av = st.echo.nextAv
      const event = triggerEcho(st, ctx, ctx.enemyCfg.defeatAll || ctx.debt ? creditDefeats : null)
      if (event) finishEvent(st, ctx, event)
      continue
    }
    if (t > ctx.totalAV + 1e-9) {
      st.av = ctx.totalAV
      // 战斗结束前把已满的终结技放掉
      for (var q = st.shared.lastUltIndex ?? 0; q < ctx.members.length; q++) {
        if (ctx.members[q].policy.ultMode === 'auto' && ultReady(st, ctx, q)) castUlt(st, ctx, q)
        if (st.shared.resurgences?.length && st.shared.territory == null && !cleared(st, ctx)) {
          st.shared.lastUltIndex = q + 1
          break
        }
      }
      if (q < ctx.members.length || (st.field?.slots.length === 0 && st.reachedAt == null)) continue
      st.done = true
      return st
    }
    st.av = t
    if (moon <= t + 1e-9) {
      for (const { position, lycan } of endLycan(st, ctx, refreshEnemySpeed))
        finishEvent(st, ctx, {
          av: round2(st.av),
          actor: ctx.foes[position].cfg.name,
          position,
          charId: null,
          action: 'enemy',
          skillName: 'Конец Лунного озверения',
          lycan,
          damage: 0,
          hits: [],
        })
      continue
    }
    if (bonds <= t + 1e-9 && resolveInsert(st, ctx, takeFeixiao)) continue
    if (ctx.hasBrood && resolveInsert(st, ctx, insertBrood)) continue
    if (calling) {
      followerEvent(st, ctx, callWarriors(st, ctx))
      continue
    }
    if (sideNext && !ctx.individualAttacks) {
      enemyTurn(st, ctx, false)
      continue
    }
    if (timerNext && !sideNext) {
      var tm = tms[ti]
      tm.nextAv = st.av + 10000 / tm.spd
      tm.turns = (tm.turns || 0) + 1
      const sprite = st.custom[ctx.members[tm.owner]?.charId]?.sprite
      const prana = sprite?.threats?.prana && petTimer(sprite, tm.owner) === tm.id
      if (skipSpriteTurn(st, ctx, tm)) {
        if (prana) expirePrana(sprite)
        continue
      }
      var tcopy = Object.assign({}, tm)
      callHook(ctx, tm.owner, 'onTimer', st, { timer: tcopy })
      if (prana) expirePrana(sprite)
      continue
    }
    if (enemyNext || sideNext) {
      // One insertion window per scheduled turn. Re-evaluate the queue
      // if casting changed it. Tied actors each get an independent window.
      if (st.shared.lastEnemyWindow !== st.av) {
        let inserted = false
        for (const member of ctx.members) {
          if (member.policy.ultMode === 'beforeEnemy' && ultReady(st, ctx, member.idx)) {
            castUlt(st, ctx, member.idx)
            inserted = true
          }
        }
        if (inserted) {
          st.shared.lastEnemyWindow = st.av
          continue
        }
      }
      newRound(st, ctx)
      enemyTurn(st, ctx, !sideNext)
      if (ctx.individualAttacks) delete st.shared.lastEnemyWindow
      continue
    }
    // 角色回合开始
    newRound(st, ctx)
    var u = st.units[best]
    if (u.custom.extraTurn) {
      delete u.custom.extraTurn
      st.pending = { unit: best, options: decisionOptions(st, ctx, best) }
      return st
    }
    u.turns += 1
    u.ultTurns = (u.ultTurns || 0) + 1
    u.inTurn = true
    // Moon Cocoon expires at the second ordinary turn start. ForceKill
    // permits other revives, but is neither an attack nor a healing event.
    if (st.custom[ctx.members[best].charId].cocoon) {
      const api = hookApi(st, ctx, best)
      if (tickCocoon(api)) {
        const expired = { charId: api.member.charId, damage: { lethal: true, cocoonExpired: true } }
        resolveKnockdowns(api, [expired])
        finishEvent(st, ctx, {
          av: st.av,
          actor: api.member.name,
          charId: expired.charId,
          action: 'cocoon',
          damage: 0,
          energy: round2(u.energy),
          hits: [],
          expired: { charId: expired.charId, ...(expired.rescue && { rescue: expired.rescue }) },
        })
        if (cleared(st, ctx)) {
          u.inTurn = false
          continue
        }
      }
    }
    if (releaseImprisonment(u)) controlReleased(hookApi(st, ctx, best))
    if (cleared(st, ctx)) {
      u.inTurn = false
      continue
    }
    tickCasterBuffs(st, ctx, best)
    const status = st.custom[ctx.members[best].charId]
    if (status.samBurn || status.windShear || status.threats) {
      const api = hookApi(st, ctx, best)
      if (ctx.hasLycan) lycanTurn(api)
      for (const key of ['samBurn', 'windShear']) {
        if (status[key]) tickIncoming(api, key, status, key === 'samBurn' ? 'burn' : 'windShear')
        if (cleared(st, ctx)) break
      }
      for (const key of Object.keys(status.threats ?? {})) {
        if (cleared(st, ctx)) break
        if (key === 'entangle' && status.threats[key]) {
          tickIncoming(api, key, status.threats)
          controlReleased(api)
        } else if (isPeriodic(key) && status.threats[key]) tickIncoming(api, key, status.threats)
      }
      if (cleared(st, ctx)) {
        u.inTurn = false
        continue
      }
    }
    if (ctx.members[best].navigator) navigatorCharge(hookApi(st, ctx, best), -1)
    turnRelics(hookApi(st, ctx, best))
    callHook(ctx, best, 'onTurnStart', st, {})
    for (var j = 0; j < ctx.members.length; j++) callHook(ctx, j, 'onAnyTurnStart', st, { actor: best })
    // Turn-start dispels (e.g. Huohuo) can restore the scheduled action.
    decayMarkers(status)
    if (lostTurn(status)) {
      const frozen = !!status.threats.freeze
      tickIncoming(hookApi(st, ctx, best), lostTurn(status), status.threats)
      controlReleased(hookApi(st, ctx, best))
      endTurn(st, ctx, best)
      if (frozen) u.nextAv = Math.max(st.av, u.nextAv - 5000 / u.spdCur)
      continue
    }
    if (status.threats?.domination && dominatedTurn(hookApi(st, ctx, best))) {
      endTurn(st, ctx, best)
      continue
    }
    if (u.custom._skipTurn) {
      u.custom._skipTurn = false
      endTurn(st, ctx, best)
      continue
    }
    st.pending = { unit: best, options: decisionOptions(st, ctx, best) }
    return st
  }
  st.done = true
  return st
}

// 当前角色可选动作（受 policy 约束），以及可插入的终结技组合
export function actionCandidates(st, ctx, i, policyMode) {
  var m = ctx.members[i]
  if (st.custom[m.charId].threats?.outrage && m.skills.basic)
    return [{ code: 'A', slot: 'basic', outrage: true }]
  var mode = policyMode || m.policy.mode || 'auto'
  let requested
  if (mode === 'priority') requested = priorityAction(st, ctx, i, ultimateCost(m, st.custom[m.charId]))
  if (mode === 'sequence') {
    const steps = m.sequence ?? sequenceSteps(m.policy.sequence || 'EA')
    requested = steps[(st.units[i].sequenceIndex ?? 0) % steps.length]
  }
  if (requested) mode = requested === 'A' ? 'basicOnly' : 'skillFirst'
  var list = []
  var sk = m.skills.skill
  var canSkill = sk && st.sp >= sk.spCost
  if (mode === 'basicOnly' || !canSkill) list.push({ code: 'A', slot: 'basic' })
  else if (mode === 'skillFirst') list.push({ code: 'E', slot: 'skill' })
  else {
    list.push({ code: 'E', slot: 'skill' })
    list.push({ code: 'A', slot: 'basic' })
  }
  if (!m.skills.basic)
    list = list.filter(function (a) {
      return a.slot !== 'basic'
    })
  if (!list.length && canSkill) list.push({ code: 'E', slot: 'skill' })
  var hk = m.hooks.actions
  if (typeof hk === 'function') {
    var r = hk(Object.assign(hookApi(st, ctx, i), { defaults: list, mode, requested }))
    if (Array.isArray(r) && r.length) {
      // 丢弃战技点不足 / 引用不存在技能的动作
      var ok = r.filter(function (a) {
        if (!a) return false
        if (a.run) return true
        var rs = a.slot && m.skills[a.slot]
        if (!rs) return false
        var cost = a.spCost != null ? num(a.spCost, 0) : rs.spCost
        return cost <= st.sp
      })
      list = ok.length
        ? ok
        : list.filter(function (a) {
            return a.slot === 'basic'
          })
    }
  }
  if (ctx.novaIndex != null && !st.shared.resurging)
    list = callHook(ctx, ctx.novaIndex, 'assistOptions', st, { actor: i, mode, defaults: list }) || list
  if (!list.length) list.push({ code: 'wait', slot: null })
  return list
}

function decisionOptions(st, ctx, i) {
  var acts = actionCandidates(st, ctx, i)
  var ready = []
  for (var k = 0; k < ctx.members.length; k++)
    if (ctx.members[k].policy.ultMode === 'auto' && ultReady(st, ctx, k)) ready.push(k)
  var ultSets = [[]]
  ready.forEach(function (k) {
    ultSets.push([k])
  })
  if (ready.length > 1) ultSets.push(ready.slice())
  var out = []
  ultSets.forEach(function (us) {
    acts.forEach(function (a) {
      out.push({ ults: us, action: a })
    })
  })
  return out
}

// 执行决策：先插入终结技，再执行当前角色的行动，之后追加攻击/忆灵，回合结束
export function applyDecision(st, ctx, opt) {
  if (ctx.enemyCfg.defeatAll) ctx = combatView(st, ctx)
  var i = st.pending.unit
  if (st.shared.resurging) opt = { ...opt, ults: [] }
  if (ctx.opts.recordPlan) st.plan = { i, code: opt.action.code, ults: opt.ults, previous: st.plan }
  st.pending = null
  st.steps += 1
  const previousLog = st.log
  for (var k = 0; k < opt.ults.length; k++) if (ultReady(st, ctx, opt.ults[k])) castUlt(st, ctx, opt.ults[k])
  fireAsapUlts(st, ctx)
  if (st.shared.territory != null || cleared(st, ctx)) {
    st.units[i].inTurn = false
    return st
  }
  var m = ctx.members[i]
  var a = opt.action
  // An intervening ultimate can switch the actor to another form or change SP.
  if (previousLog !== st.log) {
    var current = actionCandidates(st, ctx, i)
    a =
      current.find((x) => x.code === a.code) || current.find((x) => x.code?.[0] === a.code?.[0]) || current[0]
  }
  // A Resurgence or a tile draw offers a new choice within the same turn.
  // Merely checking candidates (including after an Ultimate) never advances it.
  if (m.policy.mode === 'sequence') st.units[i].sequenceIndex = (st.units[i].sequenceIndex ?? 0) + 1
  if (a.run) a.run(hookApi(st, ctx, i))
  else if (a.slot && m.skills[a.slot]) {
    var rs = m.skills[a.slot]
    var cost = a.spCost != null ? num(a.spCost, 0) : rs.spCost
    var co = { spCost: a.spCost, outrage: a.outrage }
    if (cost > st.sp) {
      rs = m.skills.basic || rs
      co = {}
      a = { code: ACTION_SLOTS[rs.slot] }
    }
    var entry = castSkill(st, ctx, i, rs, a.code || ACTION_SLOTS[rs.slot] || rs.slot, co)
    if (typeof a.onUse === 'function') a.onUse(hookApi(st, ctx, i), entry)
    if (a.followUps !== false && !cleared(st, ctx)) {
      // 追加攻击（默认每个自身回合 1 次）
      if (m.fuaSkills.length) castFua(st, ctx, i)
      // 忆灵随回合出手
      if (m.memoSkill && !cleared(st, ctx)) castSkill(st, ctx, i, m.memoSkill, 'M')
    }
  }
  settle(st, ctx)
  if (st.shared.resurging) {
    delete st.shared.resurging
    if (st.shared.closingTurn != null && (!st.shared.resurgences?.length || cleared(st, ctx))) {
      const original = st.shared.closingTurn
      delete st.shared.closingTurn
      closeTurn(st, ctx, original)
    }
    return st
  }
  // A ready Ultimate can be queued before the outgoing turn loses
  // buffs. Never insert one part-way through an interrupted volley.
  // https://wikiwiki.jp/star-rail/速度/行動値
  if (
    !st.units[i].custom.extraTurn &&
    !cleared(st, ctx) &&
    !st.timers.some((t) => t.data?.continuation && t.nextAv <= st.av)
  )
    fireAsapUlts(st, ctx, true)
  // Resurgence is an extra decision, not a new normal turn. Wait for
  // the entire queue before ticking effects for the original actor.
  if (st.shared.resurgences?.length && !cleared(st, ctx)) st.shared.closingTurn = i
  else closeTurn(st, ctx, i)
  return st
}

function closeTurn(st, ctx, i) {
  endTurn(st, ctx, i)
  if (!st.units[i].inTurn && ctx.members[i].policy.ultMode === 'afterTurn' && ultReady(st, ctx, i))
    castUlt(st, ctx, i)
}

function endTurn(st, ctx, i) {
  var u = st.units[i]
  // Extra actions finish inside the original turn and must not expire buffs twice.
  if (u.custom.extraTurn) {
    u.nextAv = st.av
    return
  }
  const pool = st.custom[ctx.members[i].charId]
  expirePrana(pool)
  const threats = pool.threats
  if (threats?.outrage && !--threats.outrage.left) {
    delete threats.outrage
    controlReleased(hookApi(st, ctx, i))
  }
  if (u.custom.antinomy) expireAntinomy(hookApi(st, ctx, i))
  var t = tickBuffs(u.buffs, u.turns)
  u.buffs = t.list
  tickAuras(st, i)
  u.inTurn = false
  if (t.changed) refreshSpeed(st, ctx, i)
  u.nextAv = st.av + 10000 / u.spdCur
  if (u.pendingAdvance) {
    u.nextAv = Math.max(st.av, u.nextAv - (u.pendingAdvance * 10000) / u.spdCur)
    u.pendingAdvance = 0
  }

  for (var j = 0; j < ctx.members.length; j++) callHook(ctx, j, 'onAnyTurnEnd', st, { actor: i })
}

// ---------------------------------------------------------------------------
// 结果汇总
// ---------------------------------------------------------------------------
export function buildResult(st, ctx, extraWarnings) {
  var total = st.dmg
  var byMember = ctx.members.map(function (m, i) {
    var u = st.units[i]
    var actions = {}
    for (var c in u.counts) actions[CODE_NAME[c] || c] = u.counts[c]
    return {
      charId: m.charId,
      name: m.name,
      resource: resource(m, st.custom[m.charId]),
      ...(m.support ? { support: m.support } : {}),
      healing: round1(u.custom.healing || 0),
      restored: round1(u.custom.restored || 0),
      ...(u.custom.received ? { received: { ...u.custom.received } } : {}),
      ...(u.custom.reversion ? { antinomy: { ...u.custom.reversion } } : {}),
      ...(u.custom.spriteReceived ? { spriteReceived: { ...u.custom.spriteReceived } } : {}),
      ...(u.custom.enemyEnergy ? { enemyEnergy: { ...u.custom.enemyEnergy } } : {}),
      hpRatio: st.custom[m.charId].hpRatio ?? 1,
      ...(u.custom.initialHpRatio != null
        ? { initialHpRatio: u.custom.initialHpRatio, openingHpRatio: u.custom.openingHpRatio }
        : {}),
      ...(st.custom[m.charId].threats?.prana ? { prana: st.custom[m.charId].threats.prana.left } : {}),
      ...(st.custom[m.charId].hpLimit != null ? { hpLimit: st.custom[m.charId].hpLimit } : {}),
      damage: round1(u.dmg),
      share: total > 0 ? round4(u.dmg / total) : 0,
      turns: u.turns,
      actions: actions,
    }
  })
  var rotation = {}
  ctx.members.forEach(function (m, i) {
    rotation[m.charId] = st.units[i].rot
  })
  var byType = {}
  for (var k in st.byType) byType[k] = round1(st.byType[k])
  return {
    total: round1(total),
    perCycle: round1(total / Math.max(1, ctx.battle.cycles)),
    totalAV: st.transition ? cycleEnd(ctx.battle.cycles - 1, st.transition) : ctx.totalAV,
    ...(ctx.enemyCfg.defeatAll
      ? {
          transition: st.transition,
          spentCycles: spentCycles(st.reachedAt, st.transition, atVolley(st, st.reachedAt)),
        }
      : {}),
    ...(st.shared.dreamWipe ? { dreamWipe: st.av } : {}),
    ...(st.shared.stoppedAt != null ? { stoppedAt: st.shared.stoppedAt } : {}),
    ...(ctx.battle.targetDamage || ctx.enemyCfg.reinforcements ? { reachedAt: st.reachedAt ?? null } : {}),
    byMember: byMember,
    ...(st.shared.ahaOpening ? { aha: st.shared.ahaOpening } : {}),
    ...(st.echo
      ? {
          turbulence: {
            damage: round1(st.echo.damage),
            share: total > 0 ? round4(st.echo.damage / total) : 0,
            hits: st.echo.hits,
          },
        }
      : {}),
    ...(ctx.enemyCfg.reinforcements ? { reinforcements: reinforcementScore(st, ctx) } : {}),
    byTarget: encounterTargets(st).map((en, position) => {
      const { name, maxHp, nextPhase, copyOf, minion } = ctx.allFoes[position].cfg
      const copy = copyOf != null
      const hp = copy && en.phase === 2 ? ctx.legion.second[position - ctx.legion.body - 1].cfg.maxHp : maxHp
      return {
        ...(ctx.mixedEnemies ? { name } : {}),
        position,
        damage: round1(en.damage),
        breaks: en.breaks,
        ...(en.waiting ? { waiting: true } : {}),
        ...(ctx.enemyCfg.nextWave
          ? { wave: (ctx.allFoes[position].cfg.escortOf ?? position) < ctx.enemyCount ? 1 : 2 }
          : {}),
        ...targetHealth(en, en.extraHP ?? hp),
        ...(en.sharedWith != null
          ? { sharedWith: en.sharedWith, hpLeft: en.eliminated ? 0 : targetHealth(st.enemy, hp).hpLeft }
          : {}),
        ...(en.extraHP ? { invasion: { hp: en.extraHP, suppressed: round1(en.suppressed) } } : {}),
        ...(minion
          ? {
              ...(en.waiting ? { hpLeft: 0 } : {}),
              minion: {
                kind: minion,
                spawnHP: en.spawnHP ?? 0,
                dismissedHP: round1(en.dismissedHP ?? 0),
                dismissed: !!en.dismissed,
              },
            }
          : {}),
        ...(copy
          ? {
              ...(en.waiting ? { hpLeft: 0 } : {}),
              copy: {
                owner: ctx.members[copyOf].charId,
                spawnHP: en.spawnHP ?? 0,
                dismissedHP: round1(en.dismissedHP ?? 0),
                dismissed: !!en.dismissed,
                phase: en.phase ?? 1,
              },
            }
          : {}),
        ...(ctx.enemyCfg.defeatAll && nextPhase ? { phase: en.phase ?? 1 } : {}),
        ...(ctx.enemyCfg.reinforcements ? positionScore(en) : {}),
      }
    }),
    byType: byType,
    timeline: logToArray(st.log),
    rotation: rotation,
    criteria: ctx.members.map((m) => criteria(m.panel)),
    finalStats: ctx.members.map(function (m) {
      return publicStats(m.panel)
    }),
    mainC: ctx.members[ctx.mainC] ? ctx.members[ctx.mainC].charId : null,
    breaks: encounterTargets(st).reduce((n, t) => n + t.breaks, 0),
    maxSP: ctx.battle.maxSP,
    warnings: ctx.warnings.concat(extraWarnings || []),
  }
}
