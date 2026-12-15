// https://www.prydwen.gg/star-rail/characters/blade-mortenax
// Incoming attacks use scenario targets and post-mitigation damage. Taunt
// and personal mitigation do not change that input a second time.
import { character, consumeHp, restore } from '../health.js'
import { gainEnemyDream } from './1308_acheron.js'
import { affectedPositions, attackPositions } from '../targets.js'
import { cone } from './_memory.js'
import { dropEffects, paramsOf, skillById } from './_util.js'

const fury = 'mortenax:fury'
const purgatory = 'mortenax:purgatory'

function taunt(api) {
  api.addDebuff({ key: 'mortenax:taunt', stat: 'taunt', scope: 'aoe', value: 1, duration: 1 })
}

function bind(api, positions = [0]) {
  const [, , , , , vuln, def, duration] = api.skillOf('ult').params
  const group = 'mortenax:bind'
  for (const p of positions) {
    api.addDebuff({ key: 'mortenax:def', group, stat: 'defShred', value: def, duration }, p)
    api.addDebuff({ key: 'mortenax:vuln', group, stat: 'vuln', value: vuln, duration }, p)
  }
}

function recharge(api) {
  const minimum = api.member.energyMax * 0.75
  if (api.unit.energy < minimum) api.gainEnergy(minimum - api.unit.energy)
}

function enter(api) {
  const [cost, rate, dmg, , speed] = api.skill.params
  bind(api, affectedPositions(api.ctx.enemyCount, 'aoe'))
  consumeHp(api, api.index, cost)
  api.custom.fury = true
  api.addTimer({ id: fury, name: 'Бесконечная ярость', spd: speed })
  api.addBuff({ key: 'mortenax:cr', stat: 'critRate', value: rate })
  api.addBuff({ key: 'mortenax:cd', stat: 'critDmg', value: dmg })
  api.addBuff({ key: 'mortenax:zone', stat: 'dmgBonus', value: api.eidolon >= 4 ? 1 : 0.5 }, 'team')
  if (api.ctx.members.some((m) => m.idx !== api.index && m.ch.path === 'Warlock')) {
    api.addBuff({ key: 'mortenax:nihility', stat: 'dmgBonus_ult', value: 0.75 }, 'team')
  } else api.addBuff({ key: 'mortenax:solo', stat: 'dmgBonus', value: 0.75 })
  if (api.eidolon >= 1) api.addDebuff({ key: 'mortenax:e1', stat: 'resShred', value: 0.2, persist: true })
}

function leave(api) {
  api.custom.fury = false
  api.removeTimer(fury)
  for (const key of ['mortenax:cr', 'mortenax:cd', 'mortenax:solo']) api.removeBuff(key)
  api.removeBuff('mortenax:zone', 'team')
  api.removeBuff('mortenax:nihility', 'team')
  api.removeBuff('mortenax:e1', 'enemy')
  recharge(api)
}

function skillReady(api) {
  return api.custom.fury && (api.custom.hpRatio ?? 1) * api.stats().hp > 1 + 1e-9
}

function charge(api) {
  const c = api.custom
  c.charge = Math.min(c.maxCharge, c.charge + 1)
}

function followUp(api) {
  const c = api.custom
  if (c.charge < c.maxCharge || c.running || !skillReady(api)) return
  c.charge -= c.maxCharge
  c.running = true
  api.gainEnergy(api.skillOf('talent').params[1], api.index, { regen: true })
  api.cast({ ...api.skillOf('skill'), extra: true }, { code: 'F' })
  if (api.eidolon >= 1) api.advanceTimer(fury, -0.15)
  c.running = false
}

function resolveCast(api) {
  const s = api.skill
  if (s.slot === 'ult' && api.custom.fury) {
    const other = api.member.ch.tenax
    const mult = other.mult * (api.eidolon >= 6 ? 1.5 : 1)
    const hit = { scaling: 'hp', element: 'Fire', dmgType: 'ult', target: 'aoe', mult }
    return { ...s, ...other, hits: [hit] }
  }
  if (s.slot !== 'skill') return
  // Bounce damage always lands. A fraction 1/N of each bounce is expected
  // to land on the focus target, whose Toughness is tracked by the engine.
  const hits = s.hits.map((h) => ({ ...h, asFua: !!s.extra }))
  const parts = [{ aoe: s.toughness.aoe, hits: [hits[0]] }]
  const bounce = { random: s.toughness.main, hits: [{ ...hits[1], count: 1 }] }
  for (let i = 0; i < hits[1].count; ++i) parts.push(bounce)
  return { ...s, hits, toughness: { parts } }
}

function onAction(api) {
  const s = api.skill
  const p = cone(api, '23059')
  if (api.phase === 'before') {
    if (p && api.getBuff(purgatory, 'enemy')) api.addBuff({ key: purgatory, stat: 'critDmg', value: p[4] })
    if (s.slot === 'ult' && !s.tenax) enter(api)
    if (s.slot === 'skill') consumeHp(api, api.index, s.params[3])
    if (['basic', 'enhancedBasic', 'technique'].includes(s.slot)) taunt(api)
    return
  }
  if (p) {
    api.removeBuff(purgatory)
    if (s.slot === 'skill') api.addDebuff({ key: purgatory, stat: 'critDmg', value: p[3], duration: p[2] })
  }
  if (s.slot === 'ult' && api.custom.overflow) {
    const refund = api.custom.overflow
    api.custom.overflow = 0
    api.gainEnergy(refund)
  }
}

export const override = {
  name: 'Mortenax Blade',
  patchKit(kit, member) {
    dropEffects(kit, () => true)
    const { id, name, toughness } = skillById(kit, '150714')
    kit.tenax = { id, name, toughness, tenax: true, mult: paramsOf(kit, member, id, 'ult')[0] }
    return kit
  },
  hooks: {
    resolveCast,
    onAction,
    onBattleStart(api) {
      const maxCharge = api.eidolon >= 2 ? 7 : api.skillOf('talent').params[0]
      Object.assign(api.custom, { charge: 0, overflow: 0, fury: false, maxCharge })
      recharge(api)
      if (api.eidolon >= 2) {
        api.shared.ultsAsFua = true
        api.addBuff({ key: 'mortenax:e2', stat: 'dmgBonus_fua', value: 0.75 }, 'team')
      }
    },
    onBattleReady(api) {
      if (api.index === api.ctx.openingActor) api.cast('technique', { code: 'T', noSP: true })
    },
    onTurnStart(api) {
      const p = cone(api, '23059')
      if (p && api.unit.turns === (api.unit.waveTurn ?? 1)) api.gainEnergy(p[1])
    },
    onEnergyGain(api) {
      if (api.actor !== api.index) return
      const excess = api.previousEnergy + api.amount - api.member.energyMax
      if (excess > 0) api.custom.overflow = Math.min(80, (api.custom.overflow || 0) + excess)
    },
    actions(api) {
      const basic = api.custom.fury ? { code: 'A+', slot: 'enhancedBasic' } : { code: 'A', slot: 'basic' }
      if (!skillReady(api) || api.mode === 'basicOnly') return [basic]
      const skill = { code: 'E', slot: 'skill' }
      return api.mode === 'skillFirst' ? [skill] : [skill, basic]
    },
    onTimer(api) {
      if (api.timer.id === fury) leave(api)
    },
    onAnyAction(api) {
      if (!api.isAttack || !api.custom.fury) return
      bind(api, attackPositions(api))
      charge(api)
    },
    onHpLoss(api, loss) {
      if (loss.target !== api.index || !api.custom.fury) return
      if (loss.attacked) api.custom.preHit = loss.before
      if (api.eidolon >= 6 && !api.custom.e6Spent) {
        charge(api)
        api.custom.e6Spent = true
      }
    },
    onEnemyAttack(api) {
      if (!api.custom.fury || !api.targets.includes(api.index)) return
      const p = api.attacker ?? 0
      bind(api, [p])
      charge(api)
      gainEnemyDream(api, p)
      const before = api.custom.preHit ?? api.custom.hpRatio
      delete api.custom.preHit
      if (api.hpLoss >= before) {
        leave(api)
        api.custom.hpRatio = 0
        const target = character(api)
        restore(api, target, target.max * 0.5)
      } else followUp(api)
    },
    onActionResolved: followUp,
    onAnyTurnEnd(api) {
      api.custom.e6Spent = false
    },
    onEnemyTurnEnd(api) {
      api.custom.e6Spent = false
    },
  },
}
