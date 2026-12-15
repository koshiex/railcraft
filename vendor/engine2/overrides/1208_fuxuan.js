// https://hsr.keqingmains.com/fu-xuan/
// The incoming damage pipeline reads this matrix before DEF and shields.
// Net HP loss scenarios bypass redistribution.
import { dropEffects } from './_util.js'
import { incapacitated } from '../enemy-effects.js'
import { party, restore, character, killingBlow } from '../health.js'
function matrix(api, duration) {
  api.custom.matrixGuard = true
  const p = api.skillOf('skill').params
  const current = api.getBuff('fu:hp')
  const grant = (api.stats().hp - (current?.value ?? 0)) * p[3]
  api.addBuff({ key: 'fu:hp', stat: 'hp', value: grant, duration, tickOnCaster: true }, 'team')
  api.addBuff({ key: 'fu:cr', stat: 'critRate', value: p[4], duration, tickOnCaster: true }, 'team')
  if (api.eidolon >= 1)
    api.addBuff({ key: 'fu:e1', stat: 'critDmg', value: 0.3, duration, tickOnCaster: true }, 'team')
}
function reverse(api) {
  if (killingBlow(api)) return
  if (incapacitated(api.custom, api.unit)) return
  const t = character(api)
  const p = api.skillOf('talent').params
  if (api.custom.charges > 0 && (t.pool.hpRatio ?? 1) <= p[1]) {
    api.custom.charges--
    restore(api, t, t.max * (1 - t.pool.hpRatio) * p[2])
  }
}
export const override = {
  patchKit(kit) {
    return dropEffects(kit, () => true)
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charges = 1
      api.custom.loss = 0
      if (api.ctx.opts.techniques) matrix(api, api.skillOf('technique').params[1])
    },
    onHpLoss(api, { amount }) {
      if (api.eidolon >= 6 && api.getBuff('fu:hp'))
        api.custom.loss = Math.min(api.custom.loss + amount, api.stats().hp * 1.2)
    },
    onEnemyAttack(api) {
      if (api.eidolon >= 4 && api.getBuff('fu:hp'))
        api.gainEnergy(5 * (api.recipients ?? api.targets).filter((t) => t !== api.index).length, api.index, {
          regen: true,
        })
      reverse(api)
    },
    onBattleEntry: reverse,
    onControlReleased: reverse,
    onActionResolved: reverse,
    onIncomingDot: reverse,
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'skill') {
        if (api.getBuff('fu:hp')) api.gainEnergy(20, api.index, { regen: true })
        matrix(api, api.skill.params[2])
      }
      if (api.skill.slot === 'ult') {
        const hp = api.stats().hp
        if (api.eidolon >= 6 && api.custom.loss > 0)
          api.deal(
            { target: 'aoe', mult: (api.custom.loss * 2) / hp, scaling: 'hp', dmgType: 'ult' },
            'Матрица',
            api.entry,
          )
        api.custom.loss = 0
        api.custom.charges = Math.min(2, api.custom.charges + 1)
        for (const t of party(api)) if (t.i !== api.index || t.kind) restore(api, t, hp * 0.05 + 133)
      }
    },
  },
}
