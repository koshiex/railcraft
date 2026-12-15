// https://www.prydwen.gg/star-rail/characters/rappa
// https://honkai-star-rail.fandom.com/wiki/Rappa
import { dropEffects, skillBySlot, paramsOf } from './_util.js'
import { cone } from './_memory.js'

function thirdSlash(api) {
  // The first two attacks can earn Charge before the third is launched.
  api.custom.spent = api.custom.charge
  api.custom.charge = api.eidolon >= 6 ? 5 : 0
  const mult = api.skillOf('enhancedBasic').params[2]
  return {
    aoe: 15,
    ignoreWeaknessRatio: 0.5,
    hits: [{ scaling: 'atk', dmgType: 'basic', element: 'Imaginary', target: 'aoe', mult }],
  }
}

function talent(api) {
  const [, , base, reduction, damagePer, reductionPer] = api.skillOf('talent').params
  const mult = base + damagePer * api.custom.spent
  return {
    aoe: (reduction + reductionPer * api.custom.spent) * 3,
    ignoreWeaknessRatio: 1,
    hits: [{ scaling: 'break', dmgType: 'break', element: 'Imaginary', target: 'aoe', mult }],
  }
}

function transform(api) {
  const [wbe, be, ink] = api.skill.params
  api.custom.ink = ink
  api.addBuff({ key: 'rappa:wbe', stat: 'weaknessBreakEfficiency', value: wbe })
  api.addBuff({ key: 'rappa:be', stat: 'breakEffect', value: be })
  api.addBuff({ key: 'rappa:sb', stat: 'superBreak', value: 0.6 })
  if (api.eidolon >= 1) api.addBuff({ key: 'rappa:e1', stat: 'defIgnore', value: 0.15 })
  if (api.eidolon >= 4) api.addBuff({ key: 'rappa:e4', stat: 'spdPct', value: 0.12 }, 'team')
  if (cone(api, '23033')) api.custom.raiton = 2
}

function exit(api) {
  for (const key of ['rappa:wbe', 'rappa:be', 'rappa:sb', 'rappa:e1']) api.removeBuff(key)
  if (api.eidolon >= 4) api.removeBuff('rappa:e4', 'team')
  if (api.eidolon >= 1) api.gainEnergy(20, api.index, { regen: true })
}

export const override = {
  name: 'Rappa',
  patchKit(kit, member) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'basic').toughness.parts = [0.5, 0.5]
    skillBySlot(kit, 'talent').hits = []
    const enhanced = skillBySlot(kit, 'enhancedBasic')
    const [main, side] = paramsOf(kit, member, enhanced.id)
    const hit = { scaling: 'atk', element: 'Imaginary', dmgType: 'basic', target: 'single', mult: main }
    const slash = {
      main: member.eidolon >= 2 ? 45 : 30,
      adjacent: 15,
      ignoreWeaknessRatio: 0.5,
      hits: [hit, { ...hit, target: 'adjacent', mult: side }],
    }
    enhanced.toughness = { parts: [slash, slash, thirdSlash, talent] }
    enhanced.hits = [
      { param: 0, count: 2 },
      { param: 1, target: 'adjacent', count: 2 },
      { param: 2, target: 'aoe' },
    ]
    enhanced.energyGain = 20
    const technique = skillBySlot(kit, 'technique')
    technique.energyGain = 10
    technique.toughness = { aoe: 90 }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charge = api.eidolon >= 6 ? 5 : 0
      api.custom.ink = 0
    },
    onBattleReady(api) {
      if (api.index !== api.ctx.openingActor) return
      const skill = api.skillOf('technique')
      // Each contiguous pair contributes two adjacent splash hits.
      const hits = [{ ...skill.hits[0], target: 'aoe' }]
      if (api.ctx.enemyCount > 1)
        hits.push({ ...skill.hits[1], target: 'random', count: 2 * (api.ctx.enemyCount - 1) })
      api.cast({ ...skill, hits }, { code: 'T', noSP: true })
    },
    ultReady(api) {
      return api.energyReady && !api.custom.ink
    },
    actions(api) {
      if (api.custom.ink) return [{ slot: 'enhancedBasic', code: 'A+' }]
    },
    onAction(api) {
      const slot = api.skill.slot
      if (slot === 'technique') {
        if (api.phase === 'before') api.addBuff({ key: 'rappa:tech', stat: 'ignoreWeakness', value: 1 })
        else api.removeBuff('rappa:tech')
      }
      if (api.phase !== 'after') return
      if (slot === 'ult') transform(api)
      if (slot === 'basic' || slot === 'enhancedBasic') {
        if (api.custom.raiton && --api.custom.raiton === 0) api.advance(cone(api, '23033')[2])
        if (slot === 'enhancedBasic' && --api.custom.ink === 0) exit(api)
      }
    },
    onActionResolved(api) {
      if (api.actor === api.index && api.skill.slot === 'ult') {
        // This compulsory extra turn does not consume the pending normal
        // action, tick durations, or provide a window for another ultimate.
        api.cast('enhancedBasic', { code: 'A+' })
      }
    },
    onBreak(api) {
      const elite = api.ctx.foes[api.position ?? 0].cfg.elite !== false
      const cap = api.skillOf('talent').params[0] + (api.eidolon >= 6 ? 5 : 0)
      api.custom.charge = Math.min(cap, api.custom.charge + (elite ? 2 : 1))
      if (elite) api.gainEnergy(10, api.index, { regen: true })
      const steps = Math.floor((api.stats().atk - 2400) / 100 + 1e-9)
      const value = 0.02 + 0.01 * Math.min(8, Math.max(0, steps))
      api.addDebuff({ key: 'rappa:a6', stat: 'vuln_break', value, duration: 2 }, api.position)
    },
  },
}
