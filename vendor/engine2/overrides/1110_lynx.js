// https://www.prydwen.gg/star-rail/characters/lynx/
import { dropEffects } from './_util.js'
import { cleanse } from '../enemy-effects.js'
import { character, party, restore } from '../health.js'
import { cone } from './_memory.js'
function continuous(api, to) {
  const duration = api.skillOf('talent').params[0] + 1
  api.addBuff({ key: 'lynx:regen', stat: 'regen', value: 1, duration }, to)
}
function heal(api, t, amount, ult = false) {
  const bonus = api.eidolon >= 1 && (t.pool.hpRatio ?? 1) <= 0.5 ? 0.2 : 0
  restore(api, t, amount, false, bonus + (ult ? (cone(api, '21000')?.[1] ?? 0) : 0))
}
export const override = {
  patchKit(kit) {
    return dropEffects(kit, () => true)
  },
  hooks: {
    onBattleStart(api) {
      if (api.ctx.opts.techniques) continuous(api, 'team')
    },
    onEnemyAttack(api) {
      for (const i of api.targets)
        if (api.getBuff('lynx:response', i)) api.gainEnergy(2, api.index, { regen: true })
    },
    onAnyTurnStart(api) {
      if (!api.getBuff('lynx:regen', api.actor)) return
      const p = api.skillOf('talent').params
      const hp = api.stats().hp
      const extra = api.getBuff('lynx:response', api.actor) ? hp * p[3] + p[4] : 0
      heal(api, character(api, api.actor), hp * p[1] + p[2] + extra)
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params: p } = api.skill
      const hp = api.stats().hp
      if (slot === 'skill') {
        const target = api.member.allyTarget
        const value = hp * (p[0] + (api.eidolon >= 6 ? 0.06 : 0)) + p[1]
        api.addBuff({ key: 'lynx:response', stat: 'hp', value, duration: p[2] }, target)
        if (api.eidolon >= 2)
          api.addBuff({ key: 'lynx:e2guard', stat: 'debuffGuard', value: 1, duration: p[2] }, target)
        if (api.eidolon >= 4)
          api.addBuff({ key: 'lynx:e4', stat: 'atk', value: 0.03 * hp, duration: 1 }, target)
        if (api.eidolon >= 6)
          api.addBuff({ key: 'lynx:e6', stat: 'effectRes', value: 0.3, duration: p[2] }, target)
        heal(api, character(api, target), hp * p[3] + p[4])
        continuous(api, target)
      }
      if (slot === 'ult') {
        for (let i = 0; i < api.teamSize; i++) cleanse(api.forUnit(i), true)
        for (const t of party(api)) heal(api, t, hp * p[1] + p[2], true)
        continuous(api, 'team')
      }
    },
  },
}
