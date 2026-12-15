// https://www.prydwen.gg/star-rail/characters/archer/
import { fate } from './_fate.js'
import { skillBySlot } from './_util.js'

function charge(api, count) {
  api.custom.charge = Math.min(api.skillOf('ult').params[2], api.custom.charge + count)
}

function fire(api) {
  const skill = api.skillOf('skill')
  api.cast(skill, { code: 'E' })
  // Resolve teammate reactions first. A joint Follow-Up can restore enough
  // SP to keep this Circuit Connection active.
  if (api.custom.shots < skill.params[4] && api.sp() >= skill.spCost) api.extraTurn()
}

export const override = fate({
  patchKit(kit) {
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { shots: 0, charge: 1 })
      if (api.eidolon >= 4) api.addBuff({ key: 'archer:e4', stat: 'dmgBonus_ult', value: 1.5 })
      if (api.eidolon >= 6) api.addBuff({ key: 'archer:e6', stat: 'defIgnore_skill', value: 0.2 })
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onTurnStart(api) {
      if (api.eidolon >= 6) api.gainSP(1)
    },
    actions(api) {
      if (api.sp() < api.skillOf('skill').spCost) return [{ slot: 'basic', code: 'A' }]
      const skill = { slot: 'skill', code: 'E', run: fire }
      if (api.custom.shots) return [skill]
      return api.defaults.map((a) => (a.slot === 'skill' ? skill : a))
    },
    onSPChange(api) {
      if (api.amount > 0 && api.sp() >= 4)
        api.addBuff({ key: 'archer:a6', stat: 'critDmg', value: 1.2, duration: 1 })
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult' && api.eidolon >= 2) {
          api.addDebuff({
            key: 'archer:e2:pen',
            stat: 'resShred_Quantum',
            scope: 'single',
            value: 0.2,
            duration: 2,
            group: 'archer:e2',
          })
          api.addDebuff({
            key: 'archer:e2:weak',
            stat: 'weak_Quantum',
            value: 1,
            duration: 2,
            group: 'archer:e2',
          })
        }
        return
      }
      if (slot === 'skill') {
        api.custom.shots++
        api.addBuff({
          key: 'archer:circuit',
          stat: 'dmgBonus_skill',
          value: params[1],
          maxStacks: params[2] + Number(api.eidolon >= 6),
        })
        if (api.eidolon >= 1 && api.custom.shots === 3) api.gainSP(2)
      }
      if (slot === 'ult' || slot === 'technique') charge(api, params[1])
      if (slot === 'fua') api.gainSP(1)
    },
    onAttackResolved(api) {
      if (api.actor === api.index || api.skill.partner === api.index || api.custom.charge < 1) return
      api.custom.charge--
      const talent = api.skillOf('talent')
      api.cast(
        {
          ...talent,
          slot: 'fua',
          hits: [
            { target: 'single', element: 'Quantum', scaling: 'atk', dmgType: 'fua', mult: talent.params[0] },
          ],
        },
        { code: 'F' },
      )
    },
    onAnyTurnEnd(api) {
      if (api.actor !== api.index) return
      api.custom.shots = 0
      api.removeBuff('archer:circuit')
    },
  },
})
