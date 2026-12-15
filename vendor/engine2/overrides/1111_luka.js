// https://www.prydwen.gg/star-rail/characters/luka
// https://www.miyoushe.com/sr/article/42175678
import { check } from '../random.js'
import { skillBySlot } from './_util.js'
import { afflicted, apply, detonate, lands, prepare, technique } from './_dot.js'

function will(api, amount) {
  const gained = Math.min(amount, 4 - api.custom.will)
  api.custom.will += gained
  api.gainEnergy(3 * gained, api.index, { regen: true })
  if (api.eidolon >= 4) {
    for (let i = 0; i < gained; i++)
      api.addBuff({ key: 'luka:e4', stat: 'atkPct', value: 0.05, maxStacks: 4 })
  }
}

export const override = {
  patchKit(kit) {
    prepare(kit)
    // A6: three punches, each with a fixed 50% chance of one extra hit.
    // The additional hits do not trigger further hits.
    skillBySlot(kit, 'enhancedBasic').hits[0].count = 4.5
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.will = 0
      will(api, 1)
    },
    onBattleReady: technique,
    resolveCast(api) {
      // Roll in onAction where the log entry exists. Never write the result
      // back into the shared skill used by subsequent casts or search branches.
      if (api.state.rng && api.skill.slot === 'enhancedBasic') {
        return { ...api.skill, hits: api.skill.hits.map((h) => ({ ...h })) }
      }
    },
    actions(api) {
      return api.defaults.map((a) =>
        a.slot === 'basic' && api.custom.will >= 2 ? { slot: 'enhancedBasic', code: 'A+' } : a,
      )
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (api.eidolon >= 1 && afflicted(api, 'Physical')) {
          api.addBuff({ key: 'luka:e1', stat: 'dmgBonus', value: 0.15, duration: 2 })
        }
        if (slot === 'enhancedBasic') {
          api.custom.will -= 2
          if (api.state.rng) {
            let punches = 3
            for (let i = 0; i < 3; i++) if (check(api, 'Лука · дополнительный удар', 0.5)) punches++
            api.skill.hits[0].count = punches
          }
        }
        if (slot === 'ult') {
          will(api, params[4])
          if (lands(api, 'Лука · уязвимость', params[1])) {
            api.addDebuff({
              key: 'luka:vuln',
              stat: 'vuln',
              value: params[2],
              duration: params[3],
              scope: 'single',
            })
          }
        }
        return
      }
      if (slot === 'skill' || slot === 'technique') {
        const [, , hpCap, mult, duration] = api.skillOf('skill').params
        if (lands(api, 'Лука · Кровотечение', params[1])) apply(api, 'Physical', 0, mult, duration, { hpCap })
        const weakness = api.ctx.enemyWeak.Physical || api.getBuff('weak_Physical', 'enemy')
        const extra = slot === 'skill' && api.eidolon >= 2 && weakness
        will(api, extra ? 2 : 1)
      }
      if (slot === 'basic') will(api, 1)
      if (slot === 'enhancedBasic') {
        detonate(api, [api.skillOf('talent').params[1]], 'Physical')
        if (api.eidolon >= 6) {
          const punches = api.skill.hits[0].count
          for (let i = 0; i < Math.floor(punches); i++) detonate(api, [0.08], 'Physical')
          if (!Number.isInteger(punches)) detonate(api, [0.04], 'Physical')
        }
      }
    },
  },
}
