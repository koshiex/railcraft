// https://honkai-star-rail.fandom.com/wiki/Xueyi
// https://hsr.keqingmains.com/ruan-mei/ (Karma rounds down)
import { protectedSam } from '../sam.js'
import { dropEffects, skillBySlot } from './_util.js'
import { party, restore } from '../health.js'

function convert(api) {
  const value = Math.min(2.4, api.stats().breakEffect)
  if (api.custom.conversion === value) return
  api.custom.conversion = value
  api.addBuff({ key: 'xueyi:a2', stat: 'dmgBonus', value })
}

function judgment(api) {
  const target = api.enemy()
  const broken = target.broken || api.ctx.enemyCfg.alwaysBroken
  const remaining = broken ? api.shared.exo || 0 : target.toughness
  const reduction =
    api.ctx.enemyCfg.allowBreak === false || protectedSam(api.state, api.ctx)
      ? 0
      : Math.min(remaining, api.skill.toughness.main)
  const [, per, max] = api.skill.params
  const bonus = Math.min(max, per * Math.floor(reduction / 30 + 1e-9))
  const half = !broken && target.toughness >= api.ctx.totalToughness / 2
  api.addBuff({ key: 'xueyi:q', stat: 'dmgBonus_ult', value: bonus + (half ? 0.1 : 0) })
}

function followUp(api) {
  const skill = api.skillOf('talent')
  const hit = { scaling: 'atk', dmgType: 'fua', target: 'random', element: 'Quantum', mult: skill.params[1] }
  const parts = Array.from({ length: 3 }, () => ({ random: skill.toughness.main, hits: [hit] }))
  api.cast(
    { ...skill, slot: 'fua', energyGain: 3 * skill.energyGain, hits: [hit], toughness: { parts } },
    { code: 'F' },
  )
}

export const override = {
  name: 'Xueyi',
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'basic').toughness.parts = [0.4, 0.6]
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.karma = 0
      if (api.eidolon >= 1) api.addBuff({ key: 'xueyi:e1', stat: 'dmgBonus_fua', value: 0.4 })
      convert(api)
    },
    onBattleReady(api) {
      convert(api)
      if (api.index === api.ctx.openingActor) api.cast('technique', { code: 'T', noSP: true })
    },
    onAction(api) {
      const slot = api.skill.slot
      const ignores = slot === 'ult' || (slot === 'fua' && api.eidolon >= 2)
      if (api.phase === 'before') {
        convert(api)
        if (ignores) api.addBuff({ key: 'xueyi:ignore', stat: 'ignoreWeakness', value: 1 })
        if (slot === 'ult') judgment(api)
        return
      }
      if (ignores) api.removeBuff('xueyi:ignore')
      if (slot === 'ult') {
        api.removeBuff('xueyi:q')
        if (api.eidolon >= 4) api.addBuff({ key: 'xueyi:e4', stat: 'breakEffect', value: 0.4, duration: 2 })
      }
      if (slot === 'fua' && api.eidolon >= 2) {
        const target = party(api).find((t) => t.i === api.index && !t.kind)
        restore(api, target, target.max * 0.05)
      }
      convert(api)
    },
    onAttackResolved(api) {
      const reduced = api.entry.toughnessReduced
      const self = api.actor === api.index
      if (!(reduced > 0) || (self && api.skill.slot === 'fua')) return
      const cap = api.eidolon >= 6 ? 6 : api.skillOf('talent').params[0]
      api.custom.karma += self ? Math.floor(reduced / 30 + 1e-9) : 1
      if (api.custom.karma < cap) return
      api.custom.karma = Math.min(6, api.custom.karma - cap)
      followUp(api)
    },
  },
}
