// https://www.prydwen.gg/star-rail/characters/luocha/
import { strength } from '../barriers.js'
import { cleanse, incapacitated } from '../enemy-effects.js'
import { dropEffects } from './_util.js'
import { character, lowest, party, restore } from '../health.js'
function flower(api, start = false) {
  if (api.getBuff('luocha:field')) return
  const [amount, , duration] = api.skillOf('talent').params
  if (!start && ++api.custom.flowers < amount) return
  api.custom.flowers = 0
  api.addBuff({ key: 'luocha:field', stat: 'zone', value: 1, duration, tickOnCaster: true })
  if (api.eidolon >= 1)
    api.addBuff({ key: 'luocha:e1', stat: 'atkPct', value: 0.2, duration, tickOnCaster: true }, 'team')
  if (api.eidolon >= 4)
    api.addDebuff({ key: 'luocha:e4', stat: 'weaken', value: 0.12, duration, tickOnCaster: true })
}
function skill(api, t) {
  if (!t.kind) cleanse(api.forUnit(t.i), true)
  const p = api.skillOf('skill').params
  const extra = api.eidolon >= 2 && (t.pool.hpRatio ?? 1) < 0.5
  if (!extra && api.eidolon >= 2 && !t.kind)
    api.addBuff(
      { key: 'luocha:e2', stat: 'shield', value: strength(api, 0.18 * api.stats().atk + 240), duration: 2 },
      t.i,
    )
  restore(api, t, api.stats().atk * p[0] + p[1], false, extra ? 0.3 : 0)
  flower(api)
}
// Passive01_QuickHealthHP arms only on a negative HP change. The inserted
// Skill rechecks the lowest target when the current action resolves.
function observeLoss(api) {
  if (!api.custom.cooldown && !incapacitated(api.custom, api.unit)) api.custom.checkEmergency = true
}
function emergency(api) {
  if (!api.custom.checkEmergency) return
  api.custom.checkEmergency = false
  if (incapacitated(api.custom, api.unit)) return
  if (api.custom.cooldown > 0) return
  const p = api.skillOf('skill').params
  const t = lowest(party(api))
  if ((t.pool.hpRatio ?? 1) > p[2]) return
  api.custom.cooldown = p[3]
  skill(api, t)
  api.gainEnergy(10, api.index, { regen: true })
}
export const override = {
  patchKit(kit) {
    return dropEffects(kit, () => true)
  },
  hooks: {
    onBattleStart(api) {
      api.custom.flowers = 0
      api.custom.cooldown = 0
      if (api.ctx.opts.techniques) flower(api, true)
    },
    onTurnStart(api) {
      if (api.custom.cooldown > 0) api.custom.cooldown--
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'skill') skill(api, character(api, api.member.allyTarget))
      if (api.skill.slot === 'ult') {
        flower(api)
        if (api.eidolon >= 6) api.addDebuff({ key: 'luocha:e6', stat: 'resShred', value: 0.2, duration: 2 })
      }
    },
    onActionResolved(api) {
      if (api.isAttack && api.getBuff('luocha:field')) {
        const atk = api.stats().atk
        const p = api.skillOf('talent').params
        for (const t of party(api)) {
          const actor = t.i === api.actor && Boolean(t.kind) === (api.skill.slot === 'memo')
          restore(api, t, actor ? atk * p[1] + p[3] : atk * 0.07 + 93)
        }
      }
      emergency(api)
    },
    onHpLoss: observeLoss,
    onSpriteHpLoss: observeLoss,
    onEnemyAttack: emergency,
    onTeamDot: emergency,
  },
}
