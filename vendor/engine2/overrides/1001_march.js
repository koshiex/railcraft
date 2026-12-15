// https://hsr.keqingmains.com/march-7th/
import { strength } from '../barriers.js'
import { cleanse, incapacitated } from '../enemy-effects.js'
import { dropEffects, skillBySlot } from './_util.js'
import { party, restore } from './_memory.js'
import { lowest } from '../health.js'
import { counterSkill } from '../targets.js'
import { drawTarget } from '../bounces.js'
import { inflictFreeze, clearFreeze, tickFreeze } from './_freeze.js'

function shielded(api, j) {
  return api.state.units[j].buffs.some((b) => b.key === 'avent:wager' || b.stat === 'shield')
}
function freeze(api, slot) {
  if (api.ctx.opts.ignoreConditions) return
  const tech = slot === 'technique'
  const p = api.skillOf(slot).params
  if (tech) {
    const position = api.state.rng ? drawTarget(api.state, api.ctx, 'march:technique') : 0
    inflictFreeze(api, 'march:freeze', p[0], position, p[2])
    return
  }
  let affected = 0
  for (let i = 0; i < api.ctx.enemyCount; i++)
    if (inflictFreeze(api, 'march:freeze', p[1] + 0.15, i, p[3])) affected++
  if (affected && api.eidolon >= 1) api.gainEnergy(6 * affected, api.index, { regen: true })
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'ult').hits.length = 1
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'technique').hits = []
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.used = 0
      if (api.eidolon >= 2)
        api.addBuff(
          {
            key: 'march:e2',
            stat: 'shield',
            value: strength(api, 0.24 * api.stats().def + 320),
            duration: 3,
          },
          lowest(party(api).filter((t) => !t.kind)).i,
        )
      if (api.ctx.openingActor === api.index) freeze(api, 'technique')
    },
    onTurnStart(api) {
      api.custom.used = 0
    },
    onAnyTurnStart(api) {
      if (api.eidolon < 6 || !api.getBuff('march:shield', api.actor)) return
      const target = party(api).find((t) => t.i === api.actor && !t.kind)
      restore(api, target, target.max * 0.04 + 106)
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'skill') cleanse(api.forUnit(api.member.allyTarget), true)
      if (api.skill.slot === 'skill')
        api.addBuff(
          {
            key: 'march:shield',
            stat: 'shield',
            value: strength(api, api.skill.params[0] * api.stats().def + api.skill.params[3]),
            duration: api.skill.params[1] + 1,
          },
          'ally',
        )
      if (api.skill.slot === 'ult') freeze(api, 'ult')
    },
    onTargetTurn: tickFreeze,
    onReinforcement: clearFreeze,
    onEnemyAttack(api) {
      if (incapacitated(api.custom, api.unit)) return
      const talent = api.skillOf('talent')
      const e4 = api.eidolon >= 4
      if (api.custom.used >= talent.params[1] + Number(e4)) return
      if (!(api.shieldedBefore?.length ?? api.targets.some((j) => shielded(api, j)))) return
      api.custom.used++
      const hits = [{ target: 'single', mult: talent.params[0], scaling: 'atk', dmgType: 'fua' }]
      if (e4) hits.push({ target: 'single', mult: 0.3, scaling: 'def', dmgType: 'fua' })
      api.cast(counterSkill(api, { ...talent, slot: 'fua', hits }), { code: 'F' })
    },
  },
}
