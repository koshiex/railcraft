// https://hsr.keqingmains.com/fire-trailblazer/
import { strength } from '../barriers.js'
import { dropEffects, skillBySlot } from './_util.js'
import { character, restore } from '../health.js'
import { debuff } from '../random.js'
function shield(api, technique = false) {
  const p = api.skillOf(technique ? 'technique' : 'talent').params
  const e2 = !technique && api.eidolon >= 2
  const base = api.stats().def * (p[0] + (e2 ? 0.02 : 0)) + (technique ? p[1] : p[3]) + (e2 ? 27 : 0)
  api.addBuff(
    {
      key: technique ? 'firemc:technique' : 'firemc:shield',
      stat: 'shield',
      value: strength(api, base),
      duration: technique ? p[2] : p[1],
    },
    technique ? 'self' : 'team',
  )
}
function charge(api) {
  api.custom.magma = Math.min(api.skillOf('talent').params[2], api.custom.magma + 1)
}
export const override = {
  patchKit(kit, member) {
    dropEffects(kit, () => true)
    if (member.eidolon >= 1) {
      skillBySlot(kit, 'basic').hits.push({ scaling: 'def', multiplier: 0.25, additional: true })
      skillBySlot(kit, 'enhancedBasic').hits.push({ scaling: 'def', multiplier: 0.5, additional: true })
    }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.magma = api.eidolon >= 4 ? 4 : 0
      if (api.ctx.opts.techniques) shield(api, true)
    },
    onTurnStart(api) {
      if (!api.unit.buffs.some((b) => b.stat === 'shield' || b.key === 'avent:wager')) return
      api.addBuff({ key: 'firemc:a6', stat: 'atkPct', value: 0.15 })
      api.gainEnergy(5, api.index, { regen: true })
    },
    onAnyTurnEnd(api) {
      if (api.actor === api.index) api.removeBuff('firemc:a6')
    },
    onEnemyAttack(api) {
      if (api.targets.includes(api.index)) charge(api)
    },
    actions(api) {
      if (!api.custom.free && api.custom.magma < 4) return
      return api.defaults.map((a) => (a.slot === 'basic' ? { code: 'A+', slot: 'enhancedBasic' } : a))
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase !== 'after') return
      if (slot === 'ult') api.custom.free = true
      if (slot === 'skill') {
        api.addBuff({ key: 'firemc:guard', stat: 'dmgReduction', value: api.skill.params[0], duration: 1 })
        api.addBuff({ key: 'firemc:a2', stat: 'dmgReduction', value: 0.15, duration: 1 }, 'team')
      }
      if (slot === 'basic' || slot === 'skill') charge(api)
      if (slot === 'skill' && !api.ctx.opts.ignoreConditions) {
        // Taunt bypasses Control RES but each foe checks its own Effect RES.
        for (let p = 0; p < api.ctx.enemyCount; p++)
          if (debuff(api, 'Провокация Первопроходца', api.skill.params[1], false, api.entry, p))
            api.addDebuff({ key: 'firemc:taunt', stat: 'taunt', value: 1, duration: api.skill.params[2] }, p)
      }
      if (slot === 'enhancedBasic') {
        if (!api.custom.free) api.custom.magma = Math.max(0, api.custom.magma - 4)
        api.custom.free = false
        restore(api, character(api), api.stats().hp * 0.05)
      }
      if (api.eidolon >= 6 && (slot === 'enhancedBasic' || slot === 'ult'))
        api.addBuff({ key: 'firemc:e6', stat: 'defPct', value: 0.1, maxStacks: 3 })
      shield(api)
    },
  },
}
