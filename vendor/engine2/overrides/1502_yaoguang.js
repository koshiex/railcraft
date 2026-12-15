// https://www.prydwen.gg/star-rail/characters/yao-guang
// https://github.com/fribbels/hsr-optimizer/blob/main/src/lib/conditionals/character/1500/Yaoguang.ts
import { composeHooks, skillBySlot } from './_util.js'
import { bounceSkill, randomHits } from '../bounces.js'
import { hitPositions } from '../targets.js'
import {
  ascension,
  commonHooks,
  elationHit,
  gainJoke,
  greatFortune,
  prepareKit,
  runMoment,
} from './_elation.js'

function refresh(api) {
  const spd = Math.floor(api.stats().spd + 1e-8)
  const value = spd < 120 ? 0 : 0.3 + Math.min(200, spd - 120) * 0.01
  if (api.custom.speed !== value) {
    api.custom.speed = value
    api.addBuff({ key: 'yao:speed', stat: 'elation', value })
  }
  const active = api.getBuff('yao:zone')
  if (!active) return
  const prior = api.getBuff('yao:share')
  const raw = api.stats().elation - (prior?.value || 0)
  const shared = api.skillOf('skill').params[1] * raw
  if (prior?.remaining === active.remaining && Math.abs(prior.value - shared) < 1e-8) return
  api.addBuff(
    { key: 'yao:share', stat: 'elation', value: shared, duration: active.remaining, tickOnCaster: true },
    'team',
  )
}

function zone(api) {
  const buff = { duration: api.skill.params[0], tickOnCaster: true }
  api.addBuff({ ...buff, key: 'yao:zone', stat: 'zoneYao', value: 1 })
  if (api.eidolon >= 2) {
    api.addBuff({ ...buff, key: 'yao:e2', stat: 'spdPct', value: 0.12 }, 'team')
    api.addBuff({ ...buff, key: 'yao:e2:elation', stat: 'elation', value: 0.16 }, 'team')
  }
  refresh(api)
}

function boon(api) {
  const src = api.stats(api.actor).elation
  const floor = Math.max(src, api.stats().elation)
  const mult = api.skillOf('talent').params[0] * (1 + (ascension(api)?.[0] || 0))
  const count = api.custom.spUsed?.[api.actor] ? 2 : 1
  const hit = elationHit(mult, api.custom.gr, 'random', count)
  // The original attacker supplies the element, CRIT and penetration stats.
  hit.finalMultiplier = (1 + floor) / (1 + src)
  const targets = hitPositions(api.entry, api.actorMember.charId)
  for (const bonus of randomHits(api, hit, targets, 'yao:boon')) {
    api.dealAs(api.actor, bonus, 'Яо Гуан · Великая милость', api.entry)
  }
}

export const override = {
  name: 'Yao Guang',
  patchKit(kit, member) {
    prepareKit(kit, member)
    skillBySlot(kit, 'talent').hits = []
    return kit
  },
  hooks: composeHooks(commonHooks, {
    onBattleStart(api) {
      api.custom.spUsed = {}
      api.addBuff({ key: 'yao:a4', stat: 'critDmg', value: 0.6 })
      if (api.eidolon >= 1) api.addBuff({ key: 'yao:e1', stat: 'defIgnore_elation', value: 0.2 }, 'team')
      if (api.eidolon >= 6) api.addBuff({ key: 'yao:e6', stat: 'amplification', value: 0.25 }, 'team')
      greatFortune(api, true)
      refresh(api)
    },
    openingTechnique(api) {
      api.cast('skill', { code: 'T', noSP: true })
    },
    refreshElation: refresh,
    onAnyTurnStart: refresh,
    onAnyActionStart(api) {
      if (api.custom.spUsed) api.custom.spUsed[api.actor] = api.spCost > 0
    },
    onAnyAction(api) {
      if (api.isAttack && api.custom.gr > 0) boon(api)
    },
    onMoment(api, moment) {
      const skill = api.skillOf('elation')
      const [, area, value, duration, count, per] = skill.params
      api.addDebuff({ key: 'yao:woe', stat: 'vuln', value, duration })
      const mult = moment.boost * (api.eidolon >= 6 ? 2 : 1)
      const hits = [
        elationHit(area * mult, moment.counted, 'aoe'),
        elationHit(per * mult, moment.counted, 'random', count),
      ]
      api.cast(bounceSkill(api, skill, hits, 60, 15))
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'skill') zone(api)
        if (slot === 'ult') {
          greatFortune(api)
          api.addBuff({ key: 'yao:pen', stat: 'resPen', value: params[1], duration: params[2] }, 'team')
        }
        return
      }
      if (slot === 'skill' || slot === 'basic') gainJoke(api, api.skillOf('skill').params[2])
      if (slot === 'elation') api.gainSP(1)
      if (slot === 'ult') {
        const tier = ascension(api)
        gainJoke(api, params[0] + (tier?.[3] || 0))
        if (tier) api.gainEnergy(tier[1])
      }
    },
    onActionResolved(api) {
      if (api.actor !== api.index || api.skill.slot !== 'ult') return
      const counted = api.eidolon >= 1 ? 40 : api.skill.params[3]
      runMoment(api, counted, api.eidolon >= 4 ? 1.5 : 1)
    },
  }),
}
