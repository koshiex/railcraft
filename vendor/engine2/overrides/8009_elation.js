// https://www.prydwen.gg/star-rail/characters/trailblazer-elation
// Both forms share the same skill and ascension parameters.
import { composeHooks, skillBySlot } from './_util.js'
import { bounceSkill } from '../bounces.js'
import {
  actor,
  ascension,
  commonHooks,
  elationHit,
  gainGR,
  gainJoke,
  greatFortune,
  partner,
  prepareKit,
  refreshAll,
  standalone,
  supportGear,
} from './_elation.js'

function highest(api) {
  return Math.max(0, ...api.shared.participants.map((i) => actor(api, i).custom.gr))
}

function prepareUltimate(api) {
  const p = api.skill.params
  const tier = ascension(api)
  const target = api.member.policy.buffTarget == null ? partner(api) : api.member.allyTarget
  const i = (api.custom.ally = target < 0 ? api.index : target)
  greatFortune(api)
  gainJoke(api, p[5])
  api.addBuff(
    { key: 'etb:ult', stat: 'critDmg', value: p[0] + (tier?.[0] || 0), duration: p[1] },
    tier ? 'team' : i,
  )
  if (api.eidolon >= 2) api.addBuff({ key: 'etb:e2', stat: 'elation', value: 0.12, duration: 2 }, i)
  supportGear(api, i)
  if (api.ctx.members[i].ch.path === 'Elation') gainGR(api, i, p[3] + api.custom.stacks * 2)
  else api.advance(p[2], i)
  api.custom.stacks = 0
  refreshAll(api)
}

function trigger(api) {
  const i = api.custom.ally
  if (api.ctx.members[i].ch.path !== 'Elation') return
  const tier = ascension(api)
  const counted = api.skill.params[4]
  if (tier && api.ctx.members[i].charId === '1511') {
    const start = api.unit.dmg
    standalone(api, api.index, highest(api), { boost: 1 + tier[1] })
    standalone(api, i, counted, { trueRef: api.unit.dmg - start, trueRatio: tier[2] })
  } else standalone(api, i, counted)
}

export const override = {
  name: 'Trailblazer • Elation',
  patchKit(kit, member) {
    prepareKit(kit, member)
    skillBySlot(kit, 'talent').hits = []
    return kit
  },
  hooks: composeHooks(commonHooks, {
    onBattleStart(api) {
      api.custom.stacks = 0
      api.addBuff({ key: 'etb:a4', stat: 'critRate', value: 0.15 })
      greatFortune(api, true)
    },
    openingTechnique(api) {
      const p = api.skillOf('technique').params
      // Deterministic common roll. No public probability for the rare 30%.
      api.addBuff({ key: 'etb:tech', stat: 'elation', value: p[2], duration: p[4] }, 'team')
      refreshAll(api)
    },
    refreshElation(api) {
      const steps = Math.floor((api.stats().atk - 1000) / 200 + 1e-9)
      const value = Math.min(6, Math.max(0, steps)) * 0.1
      if (api.custom.atkBonus === value) return
      api.custom.atkBonus = value
      api.addBuff({ key: 'etb:atk', stat: 'elation', value })
    },
    onMoment(api, moment) {
      const skill = api.skillOf('elation')
      const [count, per, split] = skill.params
      const hits = [
        elationHit(per * moment.boost, moment.counted, 'random', count),
        elationHit((split * moment.boost) / api.ctx.enemyCount, moment.counted, 'aoe'),
      ]
      api.cast(bounceSkill(api, skill, hits, skill.toughness.aoe, skill.toughness.main))
    },
    onAnyAction(api) {
      if (api.skill.slot === 'elation') api.custom.a6 = true
      if (api.actor !== api.index || !api.isAttack) return
      const [energy, punchline] = api.skillOf('talent').params
      api.gainEnergy(energy)
      gainJoke(api, punchline)
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult') prepareUltimate(api)
        if (slot === 'skill') {
          gainGR(api, api.index, params[1] + (api.custom.a6 ? 2 : 0))
          api.custom.a6 = false
        }
        if (slot === 'elation') {
          if (api.eidolon >= 4) api.addDebuff({ key: 'etb:e4', stat: 'vuln', value: 0.1, duration: 2 })
          if (api.eidolon >= 6) api.addBuff({ key: 'etb:e6', stat: 'critDmg', value: 1, duration: 3 })
        }
        return
      }
      if (slot === 'skill') {
        if (api.eidolon >= 1) api.custom.stacks = Math.min(3, api.custom.stacks + 1)
        const p = api.skillOf('talent').params
        api.deal(elationHit(p[2], highest(api), 'aoe'), 'Первопроходец · Радость', api.entry)
      }
      if (slot === 'ult') api.gainSP(1)
    },
    onActionResolved(api) {
      if (api.actor === api.index && api.skill.slot === 'ult') trigger(api)
    },
  }),
}
