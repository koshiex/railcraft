// https://www.prydwen.gg/star-rail/characters/aventurine-waveflair
// https://github.com/fribbels/hsr-optimizer/blob/main/src/lib/conditionals/character/1500/AventurineWaveflair.ts
import { composeHooks, paramsOf, skillBySlot } from './_util.js'
import { bounceSkill } from '../bounces.js'
import { incapacitated } from '../enemy-effects.js'
import {
  ascension,
  commonHooks,
  cone,
  elationCount,
  elationHit,
  gainGR,
  gainJoke,
  prepareKit,
  standalone,
  syncSpeed,
} from './_elation.js'

function refresh(api) {
  const c = api.custom
  const tier = ascension(api)
  const paired = elationCount(api) === 2 && api.findMember('1511') >= 0
  const bonus = paired && tier ? tier[1] : 0
  c.solo = elationCount(api) === 1 || !!bonus
  if (bonus !== c.bonus) {
    c.bonus = bonus
    if (bonus) api.addBuff({ key: 'wave:asc', stat: 'spdPct', value: bonus }, 'team')
    else api.removeBuff('wave:asc', 'team')
  }
  const speed = Math.floor(api.stats().spd + 1e-8)
  const value = speed < 140 ? 0 : 0.3 + 0.01 * Math.min(200, speed - 140)
  if (c.speed !== value) {
    c.speed = value
    api.addBuff({ key: 'wave:speed', stat: 'elation', value })
  }
}

function fervor(api, n) {
  const c = api.custom
  const limit = api.eidolon >= 2 ? 50 : api.skillOf('talent').params[3]
  c.fervor = Math.min(limit, c.fervor + n)
  // Passive_Energy.OnStack retries a blocked threshold on the next gain.
  // Multiple thresholds crossed while disabled produce one check on that gain.
  const tier = Math.min(api.eidolon >= 1 ? limit / 10 : 1, Math.floor(c.fervor / 10))
  if (tier > c.triggered && !incapacitated(c, api.unit)) {
    c.cheers++
    c.triggered = tier
  }
}

function flush(api) {
  const c = api.custom
  if (api.shared.inMoment || c.firing) return
  c.firing = true
  while (c.cheers > 0) {
    c.cheers--
    standalone(api, api.index, api.skillOf('talent').params[4])
    c.allIn = true
  }
  c.firing = false
}

function rider(api, enhanced) {
  const p = cone(api, '23064')
  if (!p) return
  const c = api.custom
  api.addBuff({ key: 'wave:updraft', stat: 'spdPct', value: p[1] })
  if (c.previous != null && enhanced !== c.previous) {
    api.addBuff({ key: 'wave:uptrend', stat: 'elation', value: p[2] })
  }
  c.previous = enhanced
  if (c.used % p[3] === 0) api.gainSP(1)
  refresh(api)
}

function elationSkill(api, moment) {
  const c = api.custom
  const skill = api.skillOf('elation')
  const upgraded = api.eidolon >= 6 && c.used >= 2
  const enhanced = upgraded || (!moment.standalone && c.allIn)
  const [area, n, per] = skill.params
  const [all, extra, base, bounce] = api.member.ch.enhancedElation
  const count = enhanced ? base : n
  const hits = [
    elationHit((enhanced ? all : area) * moment.boost, moment.counted, 'aoe'),
    elationHit((enhanced ? bounce : per) * moment.boost, moment.counted, 'random', count),
  ]
  const bonus = enhanced ? c.fervor : 0
  if (bonus) hits.push(elationHit(extra * moment.boost, moment.counted, 'random', bonus))
  if (c.solo) for (const hit of hits) hit.asFua = true
  if (enhanced && !moment.standalone) {
    c.fervor = c.triggered = 0
    c.allIn = false
  }
  c.used++
  const active = enhanced ? { ...skill, id: '151321', name: api.skillOf('other').name } : skill
  api.cast(bounceSkill(api, active, hits, enhanced ? 60 : 30, enhanced ? 15 : 10))
  if (api.eidolon >= 2) fervor(api, 4)
  rider(api, enhanced)
}

function teammate(api) {
  const c = api.custom
  if (api.actor === api.index || c.fervor == null) return
  if (api.isAttack) {
    const p = api.skillOf('talent').params
    const tier = c.bonus ? ascension(api) : null
    fervor(api, p[6] + (tier?.[2] || 0))
    gainJoke(api, p[5] + (c.solo ? 1 : 0) + (tier?.[3] || 0))
    if (c.solo) {
      gainGR(api, api.index, 2)
      api.addShared('waveSpeed', 25)
      syncSpeed(api)
    }
  }
  const move = ['basic', 'enhancedBasic', 'skill', 'enhancedSkill', 'ult', 'fua'].includes(api.skill.slot)
  if ((move || api.isFua) && c.uses < 6) {
    c.uses++
    api.addBuff({ key: 'wave:cd', stat: 'critDmg', value: 0.48, duration: 3 }, 'team')
    fervor(api, 2)
  }
}

export const override = {
  name: 'Aventurine • Waveflair',
  patchKit(kit, member) {
    prepareKit(kit, member)
    kit.enhancedElation = paramsOf(kit, member, '151321', 'elation')
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    return kit
  },
  hooks: composeHooks(commonHooks, {
    onBattleStart(api) {
      const c = api.custom
      c.fervor = c.triggered = c.cheers = c.uses = c.used = 0
      if (elationCount(api) >= 2) {
        api.addBuff({ key: 'wave:a4', stat: 'elation', value: 0.2 }, 'team')
        api.addBuff({ key: 'wave:self', stat: 'elation', value: 0.8 })
      }
      api.addBuff({ key: 'wave:a6', stat: 'critDmg', value: 0.48 })
      if (api.eidolon >= 1) api.addBuff({ key: 'wave:e1', stat: 'resPen', value: 0.24 })
      if (api.eidolon >= 6) api.addBuff({ key: 'wave:e6', stat: 'amplification', value: 0.25 })
      if (cone(api, '23064')) api.gainSP(1)
      refresh(api)
    },
    openingTechnique(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T', noSP: true })
    },
    refreshElation: refresh,
    onAnyTurnStart: refresh,
    onAnyAction: teammate,
    onActionResolved: flush,
    onMoment: elationSkill,
    afterMoment(api) {
      api.shared.waveSpeed = 0
      flush(api)
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (slot === 'skill') {
          api.custom.uses = 0
          if (api.eidolon >= 4)
            api.addBuff({ key: 'wave:e4', stat: 'defIgnore', value: 0.18, duration: 3 }, 'team')
        }
        if (slot === 'ult') api.addBuff({ key: 'wave:ult', stat: 'spdPct', value: p[3], duration: p[4] })
        refresh(api)
        return
      }
      if (slot === 'technique') {
        fervor(api, p[1])
        gainGR(api, api.index, p[2])
      }
      if (slot === 'skill' || slot === 'ult') {
        const skill = slot === 'skill'
        gainJoke(api, p[skill ? 1 : 2])
        fervor(api, p[skill ? 2 : 1])
        if (api.custom.gr > 0) {
          const mult = api.skillOf('talent').params[skill ? 1 : 2]
          api.deal(elationHit(mult, api.custom.gr, 'aoe'), 'Авантюрин · Радость', api.entry)
        }
      }
    },
  }),
}
