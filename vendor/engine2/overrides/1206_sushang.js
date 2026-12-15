// https://www.prydwen.gg/star-rail/characters/sushang
// https://honkai-star-rail.fandom.com/wiki/Sushang
import { dropEffects, skillBySlot } from './_util.js'
import { check } from '../random.js'

const broken = (api) => api.enemy().broken || api.ctx.enemyCfg.alwaysBroken

function haste(api) {
  const [value, duration] = api.skillOf('talent').params
  api.addBuff({ key: 'sushang:haste', stat: 'spdPct', value, duration, maxStacks: api.eidolon >= 6 ? 2 : 1 })
}

function stance(api, chance, mult) {
  if (api.state.rng) {
    if (!check(api, 'sushang:stance', chance)) return
    chance = 1
  }
  // A4 is linear in the number of prior procs, capped at 10. Keep the
  // exact stack probabilities so the expectation remains valid at the cap.
  const odds = api.custom.odds
  const expected = odds.reduce((sum, p, n) => sum + n * p, 0)
  api.addBuff({ key: 'sushang:stance', stat: 'dmgBonus_additional', value: expected * 0.025 })
  api.deal({ dmgType: 'additional', mult: mult * chance }, 'Сушан · Стойка меча', api.entry)
  api.removeBuff('sushang:stance')
  for (let i = 10; i > 0; --i) odds[i] = odds[i] * (i === 10 ? 1 : 1 - chance) + odds[i - 1] * chance
  odds[0] *= 1 - chance
}

export const override = {
  name: 'Sushang',
  patchKit(kit) {
    dropEffects(kit, () => true)
    const skill = skillBySlot(kit, 'skill')
    skill.hits = [{ param: 0 }]
    skill.toughness.parts = [0.3, 0.7]
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.odds = [1, ...Array(10).fill(0)]
      if (api.eidolon >= 4) api.addBuff({ key: 'sushang:e4', stat: 'breakEffect', value: 0.4 })
      if (api.eidolon >= 6) haste(api)
    },
    onBattleReady(api) {
      if (api.index === api.ctx.openingActor) api.cast('technique', { code: 'T', noSP: true })
    },
    onBreak: haste,
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (slot === 'skill') api.custom.refund = api.eidolon >= 1 && broken(api)
        return
      }
      if (slot === 'ult') {
        api.addBuff({ key: 'sushang:ult', stat: 'atkPct', value: p[3], duration: p[1] })
        api.advance(1)
      }
      if (slot === 'skill') {
        const chance = broken(api) ? 1 : p[2]
        stance(api, chance, p[1])
        if (api.getBuff('sushang:ult')) {
          const extra = api.skillOf('ult').params[2]
          for (let i = 0; i < 2; ++i) stance(api, chance, p[1] * extra)
        }
        if (api.custom.refund) api.gainSP(1)
      }
      if ((slot === 'skill' || slot === 'basic') && broken(api)) api.advance(0.15)
    },
  },
}
