// Caelus (8005) and Stelle (8006), Path of Harmony.
// https://www.prydwen.gg/star-rail/characters/trailblazer-harmony
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { aimedSkill } from '../bounces.js'

function shareBreakEffect(api) {
  if (api.eidolon < 4) return
  const value = api.stats().breakEffect * 0.15
  if (api.custom.lastShare === value) return
  api.custom.lastShare = value
  api.addBuff({ key: 'htb:e4', stat: 'breakEffect', value, label: 'Первопроходец E4' }, 'allies')
}

export const override = {
  name: 'Trailblazer • Harmony',
  patchKit(kit, member) {
    const skill = skillBySlot(kit, 'skill')
    const bounces = member.eidolon >= 6 ? 6 : 4
    const bounce = skill.hits.find((hit) => hit.target === 'random' || hit.target === 'bounce')
    bounce.count = bounces
    // The first hit has doubled toughness reduction (20), then 5 per bounce.
    skill.toughness = { main: 60, random: 15 * bounces }
    skill.energyGain = 6 * (1 + bounces)
    for (const slot of ['ult', 'talent', 'technique']) skillBySlot(kit, slot).effects = []
    clearTraces(kit)
    clearEidolons(kit, [4])
    return kit
  },
  hooks: {
    resolveCast(api) {
      const skill = api.skill
      if (skill.slot !== 'skill') return
      return aimedSkill(skill, 60)
    },
    onBattleStart(api) {
      if (api.ctx.opts.techniques) {
        api.addBuff(
          {
            key: 'htb:technique',
            stat: 'breakEffect',
            value: 0.3,
            duration: 2,
            label: 'Техника Первопроходца',
          },
          'team',
        )
      }
      shareBreakEffect(api)
    },
    onAnyActionStart: shareBreakEffect,
    onAnyAction: shareBreakEffect,
    onAnyTurnStart: shareBreakEffect,
    onAnyTurnEnd: shareBreakEffect,
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'skill' && api.eidolon >= 1 && !api.custom.refunded) {
        api.gainSP(1)
        api.custom.refunded = true
      }
      if (api.skill.slot !== 'ult') return
      const [duration, conversion, bonus] = api.skill.params
      const buff = { duration, tickOnCaster: true, label: 'Подтанцовка' }
      api.addBuff({ ...buff, key: 'htb:be', stat: 'breakEffect', value: bonus }, 'team')
      // The A2 bonus modifies only Backup Dancer. Do not multiply Firefly's own conversion.
      const scale = 1 + (7 - api.ctx.enemyCount) / 10
      api.addBuff({ ...buff, key: 'htb:sb', stat: 'superBreak', value: conversion * scale }, 'team')
    },
    onBreak(api) {
      api.gainEnergy(api.skillOf('talent').params[0], api.index, { regen: true })
      api.advance(0.3, 'enemy', api.position)
    },
  },
}
