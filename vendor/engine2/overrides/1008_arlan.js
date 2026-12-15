// https://hsr.keqingmains.com/arlan/
import { dropEffects, skillBySlot } from './_util.js'
import { consumeHp, character, restore } from '../health.js'
import { cleanse } from '../enemy-effects.js'
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    const q = skillBySlot(kit, 'ult')
    q.toughness = {
      parts: [
        (api) => {
          const hits = api.hitsOf('ult')
          if (api.eidolon >= 6 && api.custom.hpRatio <= 0.5) hits[1].mult = hits[0].mult
          return { main: 60, adjacent: 60, hits }
        },
      ],
    }
    return kit
  },
  hooks: {
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onDefeat(api) {
      if (api.actor !== api.index || (api.custom.hpRatio ?? 1) > 0.3 + 1e-9) return
      const self = character(api)
      restore(api, self, 0.2 * self.max)
    },
    onAction(api) {
      if (api.phase === 'after') {
        for (const key of ['lost', 'e1', 'e6']) api.removeBuff('arlan:' + key)
        return
      }
      if (api.skill.slot === 'skill') consumeHp(api, api.index, api.skill.params[0])
      if (api.eidolon >= 2 && ['skill', 'ult'].includes(api.skill.slot)) cleanse(api, true)
      const hp = api.custom.hpRatio ?? 1
      api.addBuff({ key: 'arlan:lost', stat: 'dmgBonus', value: api.skillOf('talent').params[0] * (1 - hp) })
      if (hp <= 0.5 && api.eidolon >= 1) api.addBuff({ key: 'arlan:e1', stat: 'dmgBonus_skill', value: 0.1 })
      if (hp <= 0.5 && api.eidolon >= 6) api.addBuff({ key: 'arlan:e6', stat: 'dmgBonus_ult', value: 0.2 })
    },
  },
}
