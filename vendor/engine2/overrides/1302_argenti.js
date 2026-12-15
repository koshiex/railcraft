// https://hsr.keqingmains.com/argenti/
// https://www.prydwen.gg/star-rail/characters/argenti/
import { erudition, hpFraction, targetsHit } from './_erudition.js'
import { levelOf, skillBySlot } from './_util.js'
import { livingBounce } from '../bounces.js'

function apotheosis(api, n) {
  const [, crit, cap] = api.skillOf('talent').params
  const stacks = Math.min(cap + (api.eidolon >= 4 ? 2 : 0), (api.custom.apotheosis || 0) + n)
  api.custom.apotheosis = stacks
  api.addBuff({ key: 'argenti:talent', stat: 'critRate', value: crit * stacks })
  if (api.eidolon >= 1) api.addBuff({ key: 'argenti:e1', stat: 'critDmg', value: 0.04 * stacks })
}

export const override = erudition({
  patchKit(kit, member, ctx) {
    const full = skillBySlot(kit, 'other')
    full.defaultLevel = levelOf(kit, member, full, 'ult')
    full.maxLevel = full.params.length
    const [mult, n, bonus] = full.params[full.defaultLevel - 1]
    const primary = { target: 'aoe', dmgType: 'ult', element: 'Physical', scaling: 'atk', mult }
    const bounce = { ...primary, target: 'random', mult: bonus }
    full.hits = [
      { param: 0, target: 'aoe', dmgType: 'ult' },
      { param: 2, count: n, target: 'random', dmgType: 'ult' },
    ]
    // Version 1.6 corrected the Ultimate's targeting of defeated enemies.
    // https://www.hoyolab.com/article/23866840
    const part = ctx?.enemyCfg?.reinforcements
      ? (api) => livingBounce(api, bounce, 15)
      : { random: 15, hits: [bounce] }
    full.toughness = {
      aoe: 60,
      parts: [{ aoe: 60, hits: [primary] }, ...Array(n).fill(part)],
    }
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
  },
  hooks: {
    onBattleStart(api) {
      api.gainEnergy(2 * api.ctx.enemyCount, api.index, { regen: true })
      if (api.eidolon >= 4) apotheosis(api, 2)
      if (api.eidolon >= 6) api.addBuff({ key: 'argenti:e6', stat: 'defIgnore_ult', value: 0.3 })
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) api.cast({ ...api.skillOf('technique'), energyGain: 15 }, { code: 'T' })
    },
    onReinforcement(api) {
      if (api.phaseChange) return
      api.gainEnergy(2, api.index, { regen: true })
    },
    onTurnStart(api) {
      apotheosis(api, 1)
    },
    ultReady(api) {
      return api.unit.energy >= api.skillOf('ult').params[1] - 1e-6
    },
    resolveUlt(api) {
      const full = api.skillOf('other')
      if (api.unit.energy >= full.params[3] - 1e-6) return { ...full, slot: 'ult', ultCost: full.params[3] }
      const first = api.skillOf('ult')
      return { ...first, ultCost: first.params[1] }
    },
    onAction(api) {
      if (api.phase !== 'before') return
      if (api.eidolon >= 2 && api.skill.slot === 'ult' && api.ctx.enemyCount >= 3)
        api.addBuff({ key: 'argenti:e2', stat: 'atkPct', value: 0.4, duration: 1 })
    },
    bonusAgainst(api, hit, p) {
      return hpFraction(api, p) <= 0.5 ? 0.15 : 0
    },
    onAnyAction(api) {
      if (api.actor !== api.index || !['basic', 'skill', 'ult'].includes(api.skill.slot)) return
      const n = targetsHit(api)
      api.gainEnergy(api.skillOf('talent').params[0] * n, api.index, { regen: true })
      apotheosis(api, n)
    },
  },
})
