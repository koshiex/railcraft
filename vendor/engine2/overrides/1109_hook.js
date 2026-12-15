// https://www.prydwen.gg/star-rail/characters/hook
// https://hsr.keqingmains.com/misc/4s-at-a-glance/
import { party, restore } from '../health.js'
import { afflicted, apply, cone, lands, prepare, technique } from './_dot.js'

function burn(api, position) {
  const [, base, duration, mult] = api.skillOf('skill').params
  if (!lands(api, position ? 'Хук · Горение E4' : 'Хук · Горение', position ? 1 : base, position, 'burn'))
    return
  apply(api, 'Fire', position, mult, duration + Number(api.eidolon >= 2))
}

export const override = {
  patchKit(kit, member) {
    member.disabledEffects = [...(member.disabledEffects || []), 'lc:21005:0']
    return prepare(kit)
  },
  hooks: {
    onBattleStart(api) {
      api.custom.used = {}
    },
    onBattleReady: technique,
    actions(api) {
      return api.defaults.map((a) =>
        a.slot === 'skill' && api.custom.enhanced ? { slot: 'enhancedSkill', code: 'E+' } : a,
      )
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        api.custom.talent = afflicted(api, 'Fire')
        if (api.eidolon >= 6 && api.custom.talent)
          api.addBuff({ key: 'hook:e6', stat: 'dmgBonus', value: 0.2 })
        if (slot === 'enhancedSkill' && api.eidolon >= 1) {
          api.addBuff({ key: 'hook:e1', stat: 'dmgBonus_skill', value: 0.2 })
        }
        return
      }
      if (slot === 'technique') {
        for (let i = 0; i < api.ctx.enemyCount; i++) {
          if (lands(api, 'Хук · Горение от техники', params[0], i, 'burn'))
            apply(api, 'Fire', i, params[1], params[2])
        }
        return
      }
      if (slot === 'skill' || slot === 'enhancedSkill') {
        burn(api, 0)
        api.custom.enhanced = false
      }
      if (slot === 'ult') {
        api.custom.enhanced = true
        api.advance(0.2)
        api.gainEnergy(5, api.index, { regen: true })
      }
      if (api.custom.talent) {
        const [mult, energy] = api.skillOf('talent').params
        api.deal({ mult, dmgType: 'additional' }, 'Талант Хук', api.entry)
        api.gainEnergy(energy, api.index, { regen: true })
        const t = party(api).find((x) => x.i === api.index && !x.kind)
        restore(api, t, 0.05 * t.max)
        if (api.eidolon >= 4) for (let i = 1; i < Math.min(3, api.ctx.enemyCount); i++) burn(api, i)
      }
      if (api.eidolon >= 6 && afflicted(api, 'Fire'))
        api.addBuff({ key: 'hook:e6', stat: 'dmgBonus', value: 0.2 })
      api.removeBuff('hook:e1')
      const lc = cone(api, '21005')
      const key = slot === 'enhancedSkill' ? 'skill' : slot
      if (lc && !api.custom.used[key]) {
        api.custom.used[key] = true
        api.addBuff({ key: 'hook:cone', stat: 'atkPct', value: lc[0], maxStacks: 3 })
      }
    },
    onEnemyTurn(api) {
      if (!afflicted(api, 'Fire')) api.removeBuff('hook:e6')
    },
  },
}
