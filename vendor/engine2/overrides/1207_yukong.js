// https://hsr.keqingmains.com/yukong/
import { dropEffects, skillBySlot } from './_util.js'
function stacks(api, n) {
  const p = api.skillOf('skill').params
  api.custom.bow = Math.min(p[0], n)
  if (n) {
    api.addBuff({ key: 'yukong:bow', stat: 'atkPct', value: p[1] }, 'team')
    if (api.eidolon >= 4) api.addBuff({ key: 'yukong:e4', stat: 'dmgBonus', value: 0.3 })
  } else for (const k of ['bow', 'rate', 'crit', 'e4']) api.removeBuff('yukong:' + k, 'team')
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'talent').hits = []
    const basic = skillBySlot(kit, 'basic')
    basic.toughness = {
      parts: [
        (api) => {
          const hits = [...api.skillOf('basic').hits]
          const active = api.unit.turns >= (api.custom.available ?? 0)
          if (active) {
            api.custom.available = api.unit.turns + 2
            hits.push({ ...hits[0], additional: true, mult: api.skillOf('talent').params[0] })
          }
          return { main: active ? 60 : 30, hits }
        },
      ],
    }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.bow = 0
      api.custom.full = []
      if (api.ctx.opts.techniques) stacks(api, 2)
      if (api.eidolon >= 1) api.addBuff({ key: 'yukong:e1', stat: 'spdPct', value: 0.1, duration: 2 }, 'team')
      api.addBuff({ key: 'yukong:a4', stat: 'dmgBonus_Imaginary', value: 0.12 }, 'team')
    },
    onEnergyGain(api) {
      if (
        api.eidolon < 2 ||
        api.actor === api.index ||
        !api.custom.full ||
        api.custom.full.includes(api.actor)
      )
        return
      const cap = api.ctx.members[api.actor].energyMax
      if (api.previousEnergy < cap && api.state.units[api.actor].energy >= cap) {
        api.custom.full.push(api.actor)
        api.gainEnergy(5, api.index, { regen: true })
      }
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase !== 'before') return
      if (slot === 'skill') {
        stacks(api, p[0])
        api.custom.skip = api.unit.turns
      }
      if (slot === 'ult') {
        api.custom.full = []
        if (api.eidolon >= 6) stacks(api, api.custom.bow + 1)
        if (api.custom.bow) {
          api.addBuff({ key: 'yukong:rate', stat: 'critRate', value: p[1] }, 'team')
          api.addBuff({ key: 'yukong:crit', stat: 'critDmg', value: p[2] }, 'team')
        }
      }
    },
    onAnyAction(api) {
      if (
        api.custom.bow &&
        ['basic', 'enhancedBasic', 'skill', 'enhancedSkill', 'ult'].includes(api.skill.slot)
      )
        api.gainEnergy(2, api.index, { regen: true })
    },
    onAnyTurnEnd(api) {
      if (!api.custom.bow || (api.actor === api.index && api.custom.skip === api.unit.turns)) return
      stacks(api, api.custom.bow - 1)
    },
  },
}
