// https://www.prydwen.gg/star-rail/characters/evanescia
// https://honkai-star-rail.fandom.com/wiki/Evanescia
import { composeHooks, skillBySlot } from './_util.js'
import { bounceSkill } from '../bounces.js'
import { incapacitated } from '../enemy-effects.js'
import {
  ascension,
  commonHooks,
  cone,
  elationHit,
  gainGR,
  gainJoke,
  prepareKit,
  standalone,
} from './_elation.js'

function refresh(api) {
  const tier = ascension(api)
  const c = api.custom
  const value = api.stats().critDmg * api.skillOf('talent').params[4]
  if (c.elation !== value) {
    c.elation = value
    api.addBuff({ key: 'eva:crit', stat: 'elation', value })
  }
  if (api.eidolon >= 6) {
    const bonus = 0.15 + 0.02 * Math.min(10, Math.floor(c.gr / 100))
    if (bonus !== c.bonus) {
      c.bonus = bonus
      api.addBuff({ key: 'eva:e6', stat: 'amplification', value: bonus })
    }
  }
  if (tier) api.addBuff({ key: 'eva:asc', stat: 'defIgnore', value: tier[1] })
  else if (api.getBuff('eva:asc')) api.removeBuff('eva:asc')
}

function trade(api, origin, amount) {
  const c = api.custom
  // The two Talent conversions must never convert their own output again.
  if (c.converting || !amount) return
  c.converting = origin
  if (origin === 'energy') gainGR(api, api.index, amount)
  else api.gainEnergy(amount)
  c.converting = null
}

function fox(api) {
  const c = api.custom
  if (c.running || !(c.fox >= 240) || api.shared.inMoment || incapacitated(c, api.unit)) return
  c.running = true
  const skill = api.skillOf('talent')
  const [mult, , cost, energyGain] = skill.params
  const hits = [{ scaling: 'atk', dmgType: 'fua', target: 'aoe', element: 'Physical', mult }]
  const triggers = Math.floor(c.fox / cost)
  for (let i = 0; i < triggers; ++i) {
    c.fox -= cost
    api.cast({ ...skill, slot: 'fua', hits, energyGain }, { code: 'F' })
    if (api.eidolon >= 1) standalone(api, api.index, api.shared.joke)
  }
  c.running = false
}

function resolveUltimate(api) {
  const c = api.custom
  if (c.overflow > 0) {
    const recovery = c.overflow
    c.overflow = 0
    trade(api, 'overflow', recovery)
  }
  if (api.eidolon >= 6 && c.ults++ % 4 === 0) api.gainEnergy(120)
}

export const override = {
  name: 'Evanescia',
  patchKit(kit, member, ctx) {
    prepareKit(kit, member)
    kit.ultCost = 240
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    skillBySlot(kit, 'skill').toughness.parts = [0.2, 0.2, 0.2, 0.4]
    const q = skillBySlot(kit, 'ult')
    kit.bounces = 5 + (ctx.enemyCount === 1 ? 4 : ctx.enemyCount === 2 ? 2 : 1)
    q.hits = [
      { param: 0, target: 'aoe' },
      { param: 2, target: 'random', count: kit.bounces },
    ]
    q.toughness = { aoe: 60, random: 15 * kit.bounces }
    return kit
  },
  hooks: composeHooks(commonHooks, {
    resolveCast(api) {
      if (api.skill.slot !== 'ult') return
      const c = api.custom
      const p = api.skillOf('talent').params
      const mult = c.ready ? 1 + (ascension(api)?.[0] || 0) : 1
      const cb = Math.max(c.gr, api.member.energyMax)
      const echoes =
        c.gr > 0
          ? [elationHit(p[5] * mult, cb, 'aoe'), elationHit(p[7] * mult, cb, 'random', api.member.ch.bounces)]
          : []
      const hits = api.shared.ultsAsFua ? api.skill.hits.map((h) => ({ ...h, asFua: true })) : api.skill.hits
      return bounceSkill(api, api.skill, hits, 60, 15, echoes)
    },
    onBattleStart(api) {
      const c = api.custom
      c.fox = c.overflow = c.ults = c.party = 0
      api.addBuff({ key: 'eva:rate', stat: 'critRate', value: 0.3 })
      if (api.eidolon >= 1) api.addBuff({ key: 'eva:e1', stat: 'resPen', value: 0.2 })
      if (api.eidolon >= 2) api.addBuff({ key: 'eva:e2', stat: 'critDmg', value: 0.36 })
      if (api.eidolon >= 4) api.addBuff({ key: 'eva:e4', stat: 'defIgnore', value: 0.15 })
      const p = cone(api, '23058')
      if (p) {
        const steps = Math.floor(Math.min(p[6], Math.max(0, api.member.energyMax - p[4])) / 10)
        api.addBuff({ key: 'eva:err', stat: 'energyRegen', value: steps * p[5] })
      }
      refresh(api)
    },
    openingTechnique(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T', noSP: true })
    },
    refreshElation: refresh,
    onEnergyGain(api) {
      if (api.actor !== api.index || api.custom.fox == null) return
      const tier = ascension(api)
      if (tier) {
        const excess = Math.max(0, api.previousEnergy + api.amount - api.member.energyMax)
        api.custom.overflow = Math.min(tier[2], api.custom.overflow + excess)
      }
      api.custom.fox += Math.min(240, api.amount)
      trade(api, 'energy', api.amount)
    },
    onBanger(api, n) {
      const tier = ascension(api)
      if (tier && !api.custom.ready) {
        api.custom.party += n
        if (api.custom.party >= tier[3]) {
          api.custom.party = 0
          api.custom.ready = true
        }
      }
      trade(api, 'banger', Math.min(100, n))
    },
    onBangerEnded(api, i, amount) {
      if (i !== api.index) gainGR(api, api.index, amount * (api.eidolon >= 2 ? 1 : 0.5))
    },
    ultReady(api) {
      return api.unit.energy >= 240 - 1e-6
    },
    onMoment(api, moment) {
      const s = api.skillOf('elation')
      const hit = elationHit(s.params[1] * moment.boost, moment.counted, 'aoe')
      api.cast({ ...s, hits: [hit] })
    },
    onActionResolved: fox,
    onControlReleased: fox,
    afterMoment: fox,
    onAnyTurnStart: fox,
    onEnemyAttack: fox,
    onHit(api) {
      if (api.hit.dmgType !== 'ult' || api.custom.mult === 1) return
      if (api.result.factors) api.result.factors.final *= api.custom.mult
      return api.result.total * api.custom.mult
    },
    onAction(api) {
      const c = api.custom
      const { slot, params } = api.skill
      const p = api.skillOf('talent').params
      if (api.phase === 'before') {
        refresh(api)
        c.snapshot = c.gr
        if (slot === 'ult') {
          c.mult = c.ready ? 1 + (ascension(api)?.[0] || 0) : 1
          c.ready = false
        }
        if (slot === 'fua') api.addDebuff({ key: 'eva:fox', stat: 'vuln', value: 0.12, duration: 3 })
        if (slot === 'elation') {
          const lc = cone(api, '23058')
          if (lc) api.addDebuff({ key: 'eva:cone', stat: 'vuln', value: lc[1], duration: lc[2] })
        }
        return
      }
      if (slot === 'skill') {
        gainJoke(api, params[3])
        if (c.snapshot > 0) {
          api.deal(elationHit(p[6], c.snapshot), 'Эванесса', api.entry)
          if (api.ctx.enemyCount > 1)
            api.deal(elationHit(p[6], c.snapshot, 'adjacent'), 'Эванесса', api.entry)
        }
      }
      if (slot === 'ult') resolveUltimate(api)
      if (slot === 'technique') gainGR(api, api.index, params[1])
      if (slot === 'elation') gainGR(api, api.index, params[0] + (api.eidolon >= 1 ? 10 : 0))
      if (slot === 'fua' && c.snapshot > 0) api.deal(elationHit(p[1], c.snapshot, 'aoe'), 'Лис', api.entry)
    },
  }),
}
