// https://hsr.keqingmains.com/q/feixiao-quickguide/
// https://www.prydwen.gg/star-rail/characters/feixiao
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { incapacitated } from '../enemy-effects.js'

// The gauge stops at 12. Its hidden counter keeps two more half-stacks
// and releases them only when Feixiao spends Flying Aureus.
function earn(api, amount) {
  const overflow = Math.max(0, api.unit.energy + amount - api.member.energyMax)
  api.custom.reserve = Math.min(1, api.custom.reserve + overflow)
  api.gainEnergy(amount)
}

function follow(api) {
  const talent = api.skillOf('talent')
  const hit = { ...talent.hits[0], trigger: undefined }
  api.cast({ ...talent, slot: 'fua', hits: [hit] }, { code: 'F' })
}

function prepareUltimate(kit, rank) {
  const ult = skillBySlot(kit, 'ult')
  // p[3] is the complete damage ceiling, including p[0]. Always choose
  // the subattack matching the enemy's current break state.
  for (const p of ult.params) {
    const hit = (p[3] - p[0]) / p[2]
    for (let n = 0; n <= p[2]; n++) {
      const factor = rank >= 1 ? 1 + 0.1 * Math.min(n, 5) : 1
      p.push((n === p[2] ? p[0] : hit) * factor)
    }
  }
  ult.hits = Array.from({ length: 7 }, (_, n) => ({ param: 4 + n, dmgType: 'ult', asFua: true }))
  ult.effects = []
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    const talent = skillBySlot(kit, 'talent')
    talent.effects = []
    talent.hits[0].trigger = 'thunderhunt'
    if (member.eidolon >= 4) talent.toughness.main *= 2
    if (member.eidolon >= 6) {
      for (const p of talent.params) p[0] += 1.4
      Object.assign(talent.hits[0], { dmgType: 'ult', asFua: true })
    }
    skillBySlot(kit, 'skill').hits[0].dmgType = 'skill'
    prepareUltimate(kit, member.eidolon)
    // The technique's speed bonus applies only in the overworld.
    const technique = skillBySlot(kit, 'technique')
    technique.effects = []
    technique.hits[0].dmgType = 'technique'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.setEnergy(3)
      api.custom.ready = true
      api.custom.reserve = 0
      api.custom.extra = 0
      api.addBuff({ key: 'fei:formshift', stat: 'critDmg_fua', value: 0.36, label: 'Крит. урон бонус-атак' })
      if (api.eidolon >= 6) api.addBuff({ key: 'fei:e6', stat: 'resPen_ult', value: 0.2 })
    },
    onWaveReady(api) {
      api.member.hooks.onBattleReady(api)
    },
    onBattleReady(api) {
      if (!api.ctx.opts.techniques) return
      if (!api.state.transition) earn(api, 1)
      if (api.ctx.openingActor >= 0 && api.ctx.openingActor !== api.index) return
      const skill = api.skillOf('technique')
      const p = skill.params
      const mult = Math.min(p[5], p[2] + (api.ctx.enemyCount - 1) * p[4])
      const hit = { ...skill.hits[0], mult, fixedCrit: { rate: 1 } }
      api.cast({ ...skill, hits: [hit] }, { code: 'T' })
    },
    ultReady(api) {
      return api.unit.energy >= api.skillOf('talent').params[2]
    },
    onTurnStart(api) {
      if (api.unit.turns > 1 && api.custom.ready) earn(api, 0.5)
      api.custom.ready = true
      api.custom.extra = 0
    },
    onAnyTurnEnd(api) {
      if (api.actor !== api.index) return
      const stacks = api.getBuff('fei:cone')?.stacks
      if (stacks === 1) api.removeBuff('fei:cone')
      if (stacks > 1) api.setStacks('fei:cone', stacks - 1)
    },
    onAnyActionStart(api) {
      if (api.actor !== api.index || !api.isFua) return
      const lc = api.member.member.lightcone
      if (String(lc?.id) !== '23031') return
      const [, value, maxStacks] = api.ctx.data.lightcones[lc.id].params[(lc.superimposition || 1) - 1]
      api.addBuff({ key: 'fei:cone', stat: 'defIgnore_ult', value, maxStacks, label: 'Игнорирование защиты' })
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'after') {
        if (slot === 'ult') {
          api.removeBuff('fei:weak')
          api.removeBuff('fei:eff')
        }
        return
      }
      if (slot === 'skill') {
        api.addBuff({ key: 'fei:atk', stat: 'atkPct', value: 0.48, duration: 3, label: 'Сила атаки' })
      } else if (slot === 'fua') {
        const p = api.skill.params
        api.addBuff({
          key: 'fei:dmg',
          stat: 'dmgBonus',
          value: p[4],
          duration: p[5],
          label: 'Громовая охота',
        })
        if (api.eidolon >= 4) api.addBuff({ key: 'fei:e4', stat: 'spdPct', value: 0.08, duration: 2 })
      } else if (slot === 'ult') {
        api.setEnergy(api.unit.energy + api.custom.reserve - api.skillOf('talent').params[2])
        api.custom.reserve = 0
        api.addBuff({ key: 'fei:weak', stat: 'ignoreWeakness', value: 1 })
        if (!api.enemy().broken && !api.ctx.enemyCfg.alwaysBroken) {
          api.addBuff({ key: 'fei:eff', stat: 'weaknessBreakEfficiency', value: api.skill.params[1] })
        }
      }
    },
    onAnyAction(api) {
      if (!api.isAttack || (api.actor === api.index && api.skill.slot === 'ult')) return
      // Store half-points to preserve progress between attacks. E2 makes a
      // qualifying follow-up worth 1 point total, not 1.5 (KQM E2 note).
      const extra = api.eidolon >= 2 && api.isFua && api.custom.extra < 6
      if (extra) api.custom.extra++
      earn(api, extra ? 1 : 0.5)
    },
    onAttackResolved(api) {
      if (incapacitated(api.custom, api.unit)) return
      if (api.actor === api.index) {
        if (api.skill.slot === 'skill') follow(api)
      } else if (api.custom.ready) {
        api.custom.ready = false
        follow(api)
      }
    },
  },
}
