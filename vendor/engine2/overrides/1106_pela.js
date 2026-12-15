// https://hsr.keqingmains.com/pela/ — talent checks once per attack after
// resolution. Avatar_Pela_00_Ability applies PointB3 and E2 after
// DamagePerformFinish. A6 is consumed by the next attack.
import { clearEidolons, skillBySlot } from './_util.js'
import { debuff } from '../random.js'
import { recordDebuff } from './1308_acheron.js'
import { debuffed } from '../equipment.js'

function shred(api, technique) {
  const [chance, value, duration] = api.skill.params
  const label = technique ? 'Упреждающий удар' : 'Универсальное решение'
  const key = technique ? 'pela:first' : '1106:skill:110603:0'
  let landed = false
  for (let i = 0; i < api.ctx.enemyCount; i++) {
    if (!debuff(api, 'Пела · ' + label, chance, false, api.entry, i)) continue
    landed = true
    recordDebuff(api, i)
    api.addDebuff({ key, label, stat: 'defShred', value, duration }, i)
  }
  return landed
}

export const override = {
  patchKit(kit) {
    skillBySlot(kit, 'talent').effects = []
    skillBySlot(kit, 'technique').effects = []
    skillBySlot(kit, 'ult').effects = []
    for (const trace of kit.traces) {
      if (trace.anchor === 'Point07') {
        trace.effects[0].trigger = 'passive'
        trace.effects[0].condition = null
      } else trace.effects = []
    }
    clearEidolons(kit)
    return kit
  },
  hooks: {
    onDefeat(api) {
      if (api.eidolon >= 1) api.gainEnergy(5, api.index, { regen: true })
    },
    onBattleReady(api) {
      if (api.ctx.openingActor !== api.index) return
      api.cast('technique', { code: 'T' })
    },
    onAction(api) {
      if (api.phase === 'before') {
        api.custom.exposed = api.skill.slot === 'ult' && shred(api, false)
        if (
          api.eidolon >= 4 &&
          api.skill.slot === 'skill' &&
          debuff(api, 'Пела · снижение ледяного сопротивления E4', 1)
        ) {
          api.addDebuff({
            key: 'pela:ice',
            scope: 'single',
            label: 'Полный анализ',
            stat: 'resShred_Ice',
            value: 0.12,
            duration: 2,
          })
        }
        if (debuffed(api))
          api.addBuff({ key: 'pela:bash', label: 'Сокрушение', stat: 'dmgBonus', value: 0.2 })
        return
      }
      if (api.custom.exposed || debuffed(api)) {
        api.gainEnergy(api.skillOf('talent').params[0], api.index, { regen: true })
        if (api.eidolon >= 6) api.deal({ mult: 0.4, dmgType: 'additional' }, 'Доп. урон Пелы', api.entry)
      }
      api.removeBuff('pela:bash')
      if (api.isAttack) api.removeBuff('pela:wipe')
      if (api.skill.slot === 'skill' && (api.entry.dispelled?.length || api.entry.stripped?.length)) {
        api.addBuff({ key: 'pela:wipe', label: 'Пела · следующая атака', stat: 'dmgBonus', value: 0.2 })
        if (api.eidolon >= 2)
          api.addBuff({
            key: 'pela:haste',
            label: 'Пела · скорость E2',
            stat: 'spdPct',
            value: 0.1,
            duration: 2,
          })
      }
      // The technique deals damage first. Its debuff still belongs to this
      // attack for observers such as Acheron (onDebuffsResolved).
      if (api.skill.slot === 'technique') shred(api, true)
    },
  },
}
