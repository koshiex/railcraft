// https://hsr.keqingmains.com/topaz-and-numby/
// https://www.prydwen.gg/star-rail/characters/topaz
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { attackPositions } from '../targets.js'

const timer = 'topaz:numby'
const isNumby = (slot) => slot === 'skill' || slot === 'fua'

function numbyAttack(api) {
  const talent = api.skillOf('talent')
  api.custom.acting = true
  if (api.eidolon >= 4) api.advance(0.2)
  const hit = { ...talent.hits[0], trigger: undefined }
  api.cast({ ...talent, name: 'Счётовод', slot: 'fua', hits: [hit] }, { code: 'F' })
  api.custom.acting = false
}

function finishNumby(api) {
  if (api.custom.technique) {
    api.custom.technique = false
    api.gainEnergy(api.skillOf('technique').params[0], api.index, { regen: true })
  }
  if (api.eidolon >= 2 && api.custom.acting) api.gainEnergy(5, api.index, { regen: true })
  if (api.custom.windfall) {
    api.custom.windfall--
    api.gainEnergy(10, api.index, { regen: true })
    api.removeBuff('topaz:windfall')
    api.removeBuff('topaz:e6')
    api.entry.skillName += ' · усиление'
    api.entry.hits[0].note =
      'Счётовод ×' + Number((api.skill.hits[0].mult + api.skillOf('ult').params[0]).toFixed(5))
  }
}

export const override = {
  patchKit(kit) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) s.effects = []
    // Overdraft and Skill retain their original classifications, too.
    for (const slot of ['basic', 'skill']) skillBySlot(kit, slot).hits[0].asFua = true
    skillBySlot(kit, 'talent').hits[0].trigger = 'numby'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.windfall = 0
      api.custom.technique = api.ctx.opts.techniques
      api.addTimer({ id: timer, spd: api.skillOf('talent').params[0], name: 'Счётовод' })
      // One marked focus target throughout this no-kill encounter.
      api.addDebuff({
        key: 'topaz:debt',
        scope: 'single',
        stat: 'vuln_fua',
        value: api.skillOf('skill').params[1],
        label: 'Справка о задолженности',
      })
    },
    onTimer(api) {
      if (api.timer.id === timer) numbyAttack(api)
    },
    onAction(api) {
      const slot = api.skill.slot
      if (slot === 'ult') {
        if (api.phase === 'after') api.custom.windfall = api.skill.params[3] + Number(api.eidolon >= 6)
        return
      }
      if (api.phase === 'before') {
        if (api.ctx.enemyWeak.Fire || api.enemy().debuffs.some((d) => d.stat === 'weak_Fire')) {
          api.addBuff({ key: 'topaz:weak', stat: 'dmgBonus', value: 0.15, label: 'Огненная уязвимость' })
        }
        if (isNumby(slot) && api.custom.windfall) {
          api.addBuff({ key: 'topaz:windfall', stat: 'critDmg', value: api.skillOf('ult').params[1] })
          if (api.eidolon >= 6) api.addBuff({ key: 'topaz:e6', stat: 'resPen_Fire', value: 0.1 })
        }
      } else {
        api.removeBuff('topaz:weak')
        const lc = api.member.member.lightcone
        if (String(lc?.id) === '23016') {
          const [, , value, maxStacks] = api.ctx.data.lightcones[lc.id].params[(lc.superimposition || 1) - 1]
          api.addDebuff({
            key: 'topaz:tame',
            stat: 'critDmg',
            value,
            maxStacks,
            label: 'Приручение',
            scope: 'single',
          })
        }
      }
    },
    onHit(api) {
      if (!api.custom.windfall || !['skill', 'fua'].includes(api.hit.dmgType)) return
      // Windfall adds to the skill coefficient, not to the DMG% region.
      const ratio = 1 + api.skillOf('ult').params[0] / api.hit.mult
      api.result.factors.base *= ratio
      return api.result.total * ratio
    },
    onAnyAction(api) {
      if (!api.isAttack || !attackPositions(api).includes(0)) return
      const slot = api.skill.slot
      if (api.isFua && api.eidolon >= 1) {
        api.addDebuff({
          key: 'topaz:debtor',
          scope: 'single',
          stat: 'critDmg_fua',
          value: 0.25,
          maxStacks: 2,
          label: 'Должник',
        })
      }
      if (!api.custom.acting) {
        if (api.isFua) api.advanceTimer(timer, api.skillOf('talent').params[2])
        // Both advances apply to Topaz's own Basic and Skill. A Skill
        // spends a charge only after advancing the timer.
        if (
          api.custom.windfall &&
          ['basic', 'skill', 'ult', 'enhancedBasic', 'enhancedSkill'].includes(slot)
        ) {
          api.advanceTimer(timer, api.skillOf('ult').params[2])
        }
      }
      if (api.actor === api.index && isNumby(slot)) finishNumby(api)
    },
  },
}
