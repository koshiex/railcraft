// https://hsr.keqingmains.com/hanya/ — Burden is not a debuff.
// https://mrpokke.com/hanya-unit-analysis/ — applying Skill counts too.
import { dropEffects } from './_util.js'
function apply(api) {
  if (!api.custom.remaining) {
    api.custom.remaining = api.skillOf('skill').params[1]
    api.custom.hits = 0
  }
}
function counts(api) {
  return api.isAttack && ['skill', 'enhancedSkill', 'basic', 'enhancedBasic', 'ult'].includes(api.skill.slot)
}
export const override = {
  patchKit(kit) {
    return dropEffects(kit, () => true)
  },
  hooks: {
    onBattleStart(api) {
      if (api.ctx.openingActor === api.index) apply(api)
    },
    onAnyActionStart(api) {
      if (api.actor === api.index && api.skill.slot === 'skill') apply(api)
      if (!api.custom.remaining || !counts(api)) return
      const [value, duration] = api.skillOf('talent').params
      api.addBuff(
        { key: 'hanya:talent', stat: 'dmgBonus', value: value + (api.eidolon >= 6 ? 0.1 : 0), duration },
        api.actor,
      )
    },
    onAnyAction(api) {
      if (!api.custom.remaining || !counts(api)) return
      if (++api.custom.hits % 2) return
      if (api.enemy().defeat) api.custom.paidOnDefeat = true
      api.custom.remaining--
      api.gainSP(1)
      api.gainEnergy(2, api.index, { regen: true })
      api.addBuff({ key: 'hanya:a2', stat: 'atkPct', value: 0.1, duration: 1 }, api.actor)
    },
    onDefeat(api) {
      const c = api.custom
      if (
        api.actor != null &&
        api.eidolon >= 1 &&
        c.advanceTurn !== api.unit.turns &&
        api.getBuff('hanya:atk', api.actor)
      ) {
        api.advance(0.15)
        c.advanceTurn = api.unit.turns
      }
      if (api.position) return
      // The A4 payment is independent of an ordinary Burden trigger. Neither
      // the applying Skill nor a hit that already paid out gives a second SP.
      if (c.remaining && !c.paidOnDefeat && !(api.caster === api.index && api.slot === 'skill')) api.gainSP(1)
      c.hits = c.remaining = 0
      delete c.paidOnDefeat
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'skill' && api.eidolon >= 2)
        api.addBuff({ key: 'hanya:e2', stat: 'spdPct', value: 0.2, duration: 1 })
      if (api.skill.slot === 'ult') {
        const [atk, turns, ratio] = api.skill.params
        const duration = turns + Number(api.eidolon >= 4)
        api.addBuff({ key: 'hanya:spd', stat: 'spd', value: ratio * api.stats().spd, duration }, 'ally')
        api.addBuff({ key: 'hanya:atk', stat: 'atkPct', value: atk, duration }, 'ally')
      }
    },
  },
}
