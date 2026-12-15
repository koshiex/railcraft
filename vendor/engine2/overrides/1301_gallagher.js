// https://hsr.keqingmains.com/q/gallagher-quickguide/
import { party, restore, character } from '../health.js'
import { skillBySlot } from './_util.js'

export const override = {
  name: 'Gallagher',
  patchKit(kit) {
    // Besotted is a timed debuff, not a permanent vulnerability.
    skillBySlot(kit, 'talent').effects = []
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    return kit
  },
  hooks: {
    onBattleReady(api) {
      if (api.index === api.ctx.openingActor) api.cast('technique', { code: 'T', noSP: true })
    },
    actions(api) {
      if (!api.custom.enhanced) return
      return api.defaults.map((a) => (a.slot === 'basic' ? { code: 'A+', slot: 'enhancedBasic' } : a))
    },
    onAttackResolved(api) {
      if (!api.getBuff('gallagher:besotted', 'enemy')) return
      const amount = api.skillOf('talent').params[1]
      const targets =
        api.actor === api.index && api.skill.slot === 'enhancedBasic'
          ? party(api)
          : [character(api, api.actor)]
      const bonus = Math.min(0.75, api.stats().breakEffect * 0.5)
      for (const t of targets) restore(api, t, amount, false, bonus)
    },
    onAction(api) {
      if (api.phase === 'after' && api.skill.slot === 'skill') {
        restore(
          api,
          character(api, api.member.allyTarget),
          api.skill.params[0],
          false,
          Math.min(0.75, api.stats().breakEffect * 0.5),
        )
      }
      const slot = api.skill.slot
      if (api.phase !== 'before') return
      if (slot === 'enhancedBasic') {
        api.custom.enhanced = false
        const [, value, duration] = api.skill.params
        api.addDebuff({
          key: 'gallagher:atk',
          stat: 'atkReduction',
          label: 'Снижение силы атаки',
          value,
          duration,
        })
      }
      if (slot !== 'ult' && slot !== 'technique') return
      if (slot === 'ult') api.custom.enhanced = true
      api.addDebuff({
        key: 'gallagher:besotted',
        stat: 'vuln_break',
        value: api.skillOf('talent').params[0],
        duration: slot === 'ult' && api.eidolon >= 4 ? 3 : 2,
        label: 'Одурманивание',
      })
    },
  },
}
