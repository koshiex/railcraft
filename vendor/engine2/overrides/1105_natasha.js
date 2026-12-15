// https://www.prydwen.gg/star-rail/characters/natasha/
import { dropEffects, skillBySlot } from './_util.js'
import { cleanse } from '../enemy-effects.js'
import { character, party, restore } from '../health.js'
import { cone } from './_memory.js'

function heal(api, t, amount, ult = false) {
  const [threshold, bonus] = api.skillOf('talent').params
  const extra = ult ? (cone(api, '21000')?.[1] ?? 0) : 0
  restore(api, t, amount, false, extra + ((t.pool.hpRatio ?? 1) <= threshold ? bonus : 0))
}
export const override = {
  patchKit(kit, member) {
    dropEffects(kit, () => true)
    if (member.eidolon >= 6)
      skillBySlot(kit, 'basic').hits.push({ scaling: 'hp', multiplier: 0.4, additional: true })
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.addBuff({ key: 'natasha:a4', stat: 'outgoingHeal', value: 0.1 })
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onEnemyAttack(api) {
      if (!api.targets.includes(api.index)) return
      if (api.eidolon >= 4) api.gainEnergy(5, api.index, { regen: true })
      if (api.eidolon >= 1 && !api.custom.emergency && api.custom.hpRatio <= 0.3) {
        api.custom.emergency = true
        heal(api, character(api), api.stats().hp * 0.15 + 400)
      }
    },
    onAnyTurnStart(api) {
      const j = api.actor
      const main = api.getBuff('natasha:continuous', j)
      const e2 = api.getBuff('natasha:e2', j)
      if (!main && !e2) return
      const p = api.skillOf('skill').params
      const hp = api.stats().hp
      const t = character(api, j)
      if (main) heal(api, t, hp * p[1] + p[4])
      if (e2) heal(api, t, hp * 0.06 + 160)
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params: p } = api.skill
      const hp = api.stats().hp
      if (slot === 'skill') {
        cleanse(api.forUnit(api.member.allyTarget))
        heal(api, character(api, api.member.allyTarget), hp * p[0] + p[3])
        api.addBuff({ key: 'natasha:continuous', stat: 'regen', value: 1, duration: p[2] + 1 }, 'ally')
      }
      if (slot === 'ult')
        for (const t of party(api)) {
          if (!t.kind && api.eidolon >= 2 && (t.pool.hpRatio ?? 1) <= 0.3)
            api.addBuff({ key: 'natasha:e2', stat: 'regen', value: 1, duration: 1 }, t.i)
          heal(api, t, hp * p[0] + p[1], true)
        }
    },
  },
}
