// https://hsr.keqingmains.com/q/jade-quickguide/
// https://www.prydwen.gg/star-rail/characters/jade/
import { erudition, followUp } from './_erudition.js'
import { consumeHp } from '../health.js'
import { attackPositions } from '../targets.js'
import { skillBySlot } from './_util.js'
import { incapacitated } from '../enemy-effects.js'

function assets(api, count) {
  const [cd, cap] = api.skillOf('talent').params
  const stacks = Math.min(cap, (api.custom.assets || 0) + count)
  api.custom.assets = stacks
  api.addBuff({ key: 'jade:asset', stat: 'critDmg', value: cd * stacks })
  api.addBuff({ key: 'jade:a6', stat: 'atkPct', value: 0.005 * stacks })
  if (api.eidolon >= 2 && stacks >= 15) api.addBuff({ key: 'jade:e2', stat: 'critRate', value: 0.18 })
}

function active(api) {
  return !!api.getBuff('jade:debt', api.member.allyTarget)
}

function collector(api, idx) {
  return (api.member.allyTarget === idx || (api.eidolon >= 6 && idx === api.index)) && active(api)
}

function collect(api, positions) {
  const [, hp, mult] = api.skillOf('skill').params
  api.deal(
    { scaling: 'atk', mult, positions, dmgType: 'additional', additional: true },
    'Яшма · Сборщик долгов',
    api.entry,
  )
  if (api.actor !== api.index) consumeHp(api, api.actor, hp)
}

// The charge counter keeps accumulating during control. Recheck it when
// control ends, even if nobody has attacked since the threshold was met.
function follow(api) {
  const c = api.custom
  const [, , cost, bonus, mult] = api.skillOf('talent').params
  if (c.firing || c.charge < cost || incapacitated(c, api.unit)) return
  c.firing = true
  while (c.charge >= cost && !api.cleared()) {
    c.charge -= cost
    assets(api, bonus)
    const enhanced = c.enhanced > 0
    if (enhanced) c.enhanced--
    const dmg = mult + (enhanced ? api.skillOf('ult').params[0] : 0)
    followUp(api, dmg, enhanced ? [0.1, 0.1, 0.1, 0.1, 0.6] : [0.25, 0.25, 0.25, 0.25])
  }
  c.firing = false
}

export const override = erudition({
  patchKit(kit) {
    skillBySlot(kit, 'skill').hits = []
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charge = 0
      api.custom.enhanced = 0
      assets(api, api.ctx.enemyCount)
      api.advance(0.5)
      if (api.eidolon >= 1) api.addBuff({ key: 'jade:e1', stat: 'dmgBonus_fua', value: 0.32 })
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) {
        assets(api, api.skillOf('technique').params[2])
        api.cast('technique', { code: 'T' })
      }
    },
    onReinforcement(api) {
      if (api.phaseChange) return
      assets(api, 1)
    },
    actions(api) {
      if (active(api)) return [{ code: 'A', slot: 'basic' }]
      if (api.mode === 'auto' && api.sp() >= 1) return [{ code: 'E', slot: 'skill' }]
    },
    onAnyTurnStart(api) {
      if (collector(api, api.actor)) assets(api, 3)
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult' && api.eidolon >= 4)
          api.addBuff({ key: 'jade:e4', stat: 'defIgnore', value: 0.12, duration: 3 })
        return
      }
      if (slot === 'skill') {
        const target = api.member.allyTarget
        api.addBuff(
          {
            key: 'jade:debt',
            stat: 'spd',
            value: target === api.index ? 0 : params[0],
            duration: params[3],
            tickOnCaster: true,
          },
          target,
        )
        if (api.eidolon >= 6)
          api.addBuff({
            key: 'jade:e6',
            stat: 'resPen_Quantum',
            value: 0.2,
            duration: params[3],
            tickOnCaster: true,
          })
      }
      if (slot === 'ult') api.custom.enhanced = params[1]
    },
    onAnyAction(api) {
      if (!api.isAttack) return
      const self = api.actor === api.index
      const debt = collector(api, api.actor)
      if (!self && !debt) return
      const positions = attackPositions(api)
      const n = positions.length
      if (debt) collect(api, positions)
      if (self && api.skill.slot === 'fua') return
      if (self) api.custom.charge += n
      if (debt) api.custom.charge += api.eidolon >= 1 ? Math.max(3, n) : n
    },
    onAttackResolved: follow,
    onControlReleased: follow,
  },
})
