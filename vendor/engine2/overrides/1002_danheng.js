// https://hsr.keqingmains.com/misc/4s-at-a-glance/
// https://www.prydwen.gg/star-rail/characters/dan-heng/
import { dropEffects } from './_util.js'
import { hpFraction } from './_erudition.js'
import { scoredCrit, check, debuff } from '../random.js'

const singleSkill = [
  '1001',
  '1101',
  '1105',
  '1110',
  '1202',
  '1203',
  '1211',
  '1224',
  '1225',
  '1301',
  '1306',
  '1313',
  '1314',
  '1412',
  '1414',
]
const singleUlt = ['1202', '1215', '1313', '8007', '8008']
function selected(api) {
  const actor = api.ctx.members[api.actor]
  const { slot, tag } = api.skill
  if (!['skill', 'ult'].includes(slot) || !['Support', 'Restore', 'Defence'].includes(tag)) return false
  if ((slot === 'skill' ? singleSkill : singleUlt).includes(actor.charId))
    return actor.allyTarget === api.index
  if (actor.charId === '1217' && slot === 'skill') return Math.abs(actor.allyTarget - api.index) <= 1
  return !(actor.charId === '8003' || actor.charId === '8004' || actor.charId === '1207')
}
function slowed(api) {
  return api.enemy().debuffs.some((b) => b.slow || b.stat === 'slow')
}
export const override = {
  patchKit(kit) {
    return dropEffects(kit, () => true)
  },
  hooks: {
    onBattleStart(api) {
      api.custom.cooldown = 0
      if (api.ctx.opts.techniques) api.addBuff({ key: 'dan:tech', stat: 'atkPct', value: 0.4, duration: 3 })
    },
    onTurnStart(api) {
      if (api.custom.cooldown > 0) api.custom.cooldown--
    },
    onDefeat(api) {
      if (api.eidolon >= 4 && api.actor === api.index && api.caster === api.index && api.slot === 'ult')
        api.advance(1)
    },
    onAnyAction(api) {
      if (api.actor !== api.index && !api.custom.cooldown && selected(api))
        api.addBuff({ key: 'dan:pen', stat: 'resPen_Wind', value: api.skillOf('talent').params[0] })
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (api.eidolon >= 1 && hpFraction(api) >= 0.5)
          api.addBuff({ key: 'dan:e1', stat: 'critRate', value: 0.12 })
        if (slot === 'basic' && slowed(api))
          api.addBuff({ key: 'dan:basic', stat: 'dmgBonus_basic', value: 0.4 })
        return
      }
      if (slot === 'ult' && slowed(api))
        api.deal({ dmgType: 'ult', mult: p[1] }, 'Продолжительный сон', api.entry)
      if (
        slot === 'skill' &&
        !api.ctx.opts.ignoreConditions &&
        scoredCrit(api) &&
        debuff(api, 'dan:slow', p[3])
      ) {
        api.addDebuff({
          key: 'dan:slow',
          stat: 'slow',
          value: p[1] + (api.eidolon >= 6 ? 0.08 : 0),
          duration: p[2],
        })
      }
      if (api.getBuff('dan:pen'))
        api.custom.cooldown = api.skillOf('talent').params[1] - Number(api.eidolon >= 2)
      for (const key of ['basic', 'e1', 'pen']) api.removeBuff('dan:' + key)
      if (!api.ctx.opts.ignoreConditions && check(api, 'dan:a4', 0.5))
        api.addBuff({ key: 'dan:a4', stat: 'spdPct', value: 0.2, duration: 2 })
    },
  },
}
