// https://www.prydwen.gg/star-rail/characters/gepard/
import { strength } from '../barriers.js'
import { dropEffects, skillBySlot } from './_util.js'
import { debuff } from '../random.js'
import { recordDebuff } from './1308_acheron.js'
function refresh(api) {
  api.addBuff({ key: 'gepard:a6', stat: 'atk', value: api.stats().def * 0.35 })
}
function shield(api, [ratio, duration, flat]) {
  const value = strength(api, ratio * api.stats().def + flat)
  api.addBuff({ key: 'gepard:shield', stat: 'shield', value, duration }, 'team')
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'skill').hits.length = 1
    return kit
  },
  hooks: {
    onBattleStart(api) {
      if (api.ctx.opts.techniques) shield(api, api.skillOf('technique').params)
      if (api.eidolon >= 4) api.addBuff({ key: 'gepard:e4', stat: 'effectRes', value: 0.2 }, 'team')
      refresh(api)
    },
    onTurnStart: refresh,
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'ult') shield(api, api.skill.params)
      if (
        api.skill.slot === 'skill' &&
        !api.ctx.opts.ignoreConditions &&
        debuff(api, 'gepard:freeze', api.skill.params[1] + (api.eidolon >= 1 ? 0.35 : 0), 'freeze')
      ) {
        api.custom.freeze = true
        recordDebuff(api, 0)
      }
    },
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    onEnemyTurn(api) {
      if (!api.custom.freeze) return
      api.custom.freeze = false
      api.shared.skipFrozenTurn = true
      api.deal({ mult: api.skillOf('skill').params[3], additional: true, dmgType: 'additional' }, 'Заморозка')
      if (api.eidolon >= 2) api.addDebuff({ key: 'gepard:e2', stat: 'slow', value: 0.2, duration: 1 })
    },
  },
}

function resetFocus(api) {
  if (!api.position) api.custom.freeze = false
}
