// https://hsr.keqingmains.com/bronya/ — including E4's 5 Energy and non-guaranteed CRIT.
// E1's random SP refund is intentionally omitted in deterministic mode.
import { clearEidolons, skillBySlot } from './_util.js'
import { cleanse } from '../enemy-effects.js'
import { check } from '../random.js'

export const override = {
  patchKit(kit, member) {
    const basic = skillBySlot(kit, 'basic')
    basic.hits[0].fixedCrit = { rate: 1 }
    const skill = skillBySlot(kit, 'skill')
    skill.effects = skill.effects.filter((effect) => effect.stat === 'dmgBonus')
    skill.effects[0].duration = member.eidolon >= 6 ? 2 : 1
    const aura = kit.traces.find((t) => t.anchor === 'Point08').effects[0]
    aura.trigger = 'passive'
    aura.condition = null
    clearEidolons(kit)
    return kit
  },
  hooks: {
    onTurnStart(api) {
      api.custom.followed = false
    },
    onAction(api) {
      if (api.phase !== 'after' || api.skill.slot !== 'skill') return
      if (
        api.state.rng &&
        api.eidolon >= 1 &&
        api.unit.turns >= (api.custom.refundReady ?? 0) &&
        check(api, 'bronya:e1', 0.5)
      ) {
        api.gainSP(1)
        api.custom.refundReady = api.unit.turns + 2
      }
      const target = api.member.allyTarget
      cleanse(api.forUnit(target))
      if (target !== api.index) api.advance(1, target)
      if (api.eidolon >= 2) api.custom.march = target
    },
    onAnyTurnEnd(api) {
      if (api.custom.march !== api.actor) return
      api.addBuff(
        { key: 'bronya:march', label: 'Быстрый марш', stat: 'spdPct', value: 0.3, duration: 1 },
        api.actor,
      )
      delete api.custom.march
    },
    onAnyAction(api) {
      if (api.eidolon < 4 || api.custom.followed || api.actor === api.index || !api.ctx.enemyWeak.Wind) return
      if (!['basic', 'enhancedBasic'].includes(api.skill.slot) || !api.isAttack) return
      api.custom.followed = true
      const mult = 0.8 * api.skillOf('basic').params[0]
      api.cast(
        {
          ...api.skillOf('talent'),
          slot: 'fua',
          energyGain: 5,
          hits: [{ scaling: 'atk', mult, target: 'single', element: 'Wind', dmgType: 'fua' }],
        },
        { code: 'F' },
      )
    },
  },
}
