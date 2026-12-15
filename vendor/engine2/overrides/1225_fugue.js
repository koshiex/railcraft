// https://www.prydwen.gg/star-rail/characters/tingyun-fugue
// https://honkai-star-rail.fandom.com/wiki/Fugue
import { dropEffects, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { applyToTargets, longRoad } from '../cone-models/statuses.js'
import { attackPositions } from '../targets.js'

function applyDefense(api, technique = false) {
  const [, , base, value, duration] = api.skillOf('skill').params
  const p = api.skillOf('technique').params
  const targets = technique ? api.ctx.enemyCount : attackPositions(api)
  applyToTargets(api, targets, technique ? 'Фуга · техника' : 'Фуга · молитва', technique ? p[1] : base, {
    key: 'fugue:def',
    stat: 'defShred',
    value,
    duration: technique ? p[2] : duration,
  })
}

function target(api) {
  if (api.eidolon >= 6) return 'team'
  return api.member.allyTarget
}

function pray(api) {
  const [duration, be, , , , rate] = api.skill.params
  const buff = { duration, tickOnCaster: true }
  const i = target(api)
  const keys = ['fugue:be', 'fugue:ratio', 'fugue:e1', 'fugue:e4']
  if (api.custom.target != null && api.custom.target !== i) {
    for (const key of keys) api.removeBuff(key, api.custom.target)
  }
  api.custom.target = i
  api.addBuff({ ...buff, key: 'fugue:scorch', stat: 'torridScorch', value: 1 })
  api.addBuff({ ...buff, key: keys[0], stat: 'breakEffect', value: be }, i)
  api.addBuff({ ...buff, key: keys[1], stat: 'ignoreWeaknessRatio', value: rate }, i)
  if (api.eidolon >= 1) api.addBuff({ ...buff, key: keys[2], stat: 'weaknessBreakEfficiency', value: 0.5 }, i)
  if (api.eidolon >= 4) api.addBuff({ ...buff, key: keys[3], stat: 'dmgBonus_break', value: 0.2 }, i)
  if (!api.custom.refunded) {
    api.gainSP(1)
    api.custom.refunded = true
  }
}

export const override = {
  name: 'Fugue',
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'ult').toughness.parts = [0.6, 0.1, 0.1, 0.1, 0.1]
    return kit
  },
  hooks: {
    onBattleStart(api) {
      const [sb, ratio] = api.skillOf('talent').params
      api.shared.exoMax = ratio * api.ctx.enemyToughness
      api.shared.exo = 0
      api.addBuff({ key: 'fugue:sb', stat: 'superBreak', value: sb }, 'team')
      api.addBuff({ key: 'fugue:a4', stat: 'breakEffect', value: 0.3 })
      if (api.eidolon >= 6) api.addBuff({ key: 'fugue:e6', stat: 'weaknessBreakEfficiency', value: 0.5 })
      if (api.ctx.opts.techniques) {
        applyDefense(api, true)
        api.advance(api.skillOf('technique').params[3])
      }
    },
    actions(api) {
      if (!api.getBuff('fugue:scorch')) return
      const basic = { code: 'A+', slot: 'enhancedBasic' }
      // The default rotation is Skill, Enhanced Basic, Enhanced Basic.
      // Explicit Skill policies may request a refresh before Scorch expires.
      if (api.mode === 'skillFirst' && api.sp()) return api.defaults
      return [basic]
    },
    onAnyActionStart(api) {
      if (api.isAttack && api.getBuff('fugue:ratio', api.actor)) applyDefense(api)
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'before') {
        if (slot === 'ult') api.addBuff({ key: 'fugue:ult', stat: 'ignoreWeakness', value: 1 })
        return
      }
      if (slot === 'skill') pray(api)
      if (slot === 'ult') {
        api.removeBuff('fugue:ult')
        if (api.eidolon >= 2) for (const m of api.ctx.members) api.advance(0.24, m.idx)
      }
    },
    onBreak(api) {
      api.advance(0.15, 'enemy', api.position)
      const value = api.stats().breakEffect + 1e-9 >= 2.2 ? 0.18 : 0.06
      api.addBuff({ key: 'fugue:a6', stat: 'breakEffect', value, duration: 2, maxStacks: 2 }, 'allies')
      if (api.eidolon >= 2) api.gainEnergy(3, api.index, { regen: true })
      const p = cone(api, '23035')
      if (p) longRoad(api, p)
    },
  },
}
