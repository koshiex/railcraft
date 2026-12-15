// Novaflare 3.4, skills 11205xx. https://www.prydwen.gg/star-rail/characters/blade/
// Hellscape turn timing: https://hsr.keqingmains.com/blade/
import { incapacitated } from '../enemy-effects.js'
import { character, consumeHp, recoverable, restore } from '../health.js'
export { consumeHp }
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'

const ult = [0.9, 0.96, 1.02, 1.08, 1.14, 1.2, 1.275, 1.35, 1.425, 1.5, 1.56, 1.62, 1.68, 1.74, 1.8]
const talent = [
  0.65, 0.715, 0.78, 0.845, 0.91, 0.975, 1.05625, 1.1375, 1.21875, 1.3, 1.365, 1.43, 1.495, 1.56, 1.625,
]

// Both HP kits use the same Basic and conditional equipment. The raw parser
// treats the cones and 4-piece effects below as unconditional or permanent.
export function prepareHpKit(kit, member) {
  clearEidolons(kit)
  clearTraces(kit)
  for (const s of kit.skills) {
    s.effects = []
    s.specials = []
    s.hits = []
  }
  const basic = skillBySlot(kit, 'basic')
  basic.params = basic.params.map((_, i) => [(25 + i * 5) / 100])
  basic.hits = [{ scaling: 'hp', param: 0 }]
  member.disabledEffects = [...(member.disabledEffects || []), 'lc:23009:2', 'lc:23014:1', 'lc:23014:2']
}

export function consumeAttackBuffs(api) {
  for (const key of ['unreachable', 'eclipse', 'eclipse:def']) api.removeBuff(key)
}

function addTally(api, amount) {
  api.custom.tally = Math.min(api.stats().hp * api.skillOf('ult').params[6], api.custom.tally + amount)
}

function release(api) {
  if (incapacitated(api.custom, api.unit)) return
  if (api.custom.charge < (api.eidolon >= 6 ? 4 : 5)) return
  api.custom.charge = 0
  const skill = api.skillOf('talent')
  const mult = skill.params[1] + (api.eidolon >= 6 ? 0.5 : 0)
  const hit = { ...skill.hits[0], trigger: undefined, mult }
  api.cast({ ...skill, slot: 'fua', hits: [hit] }, { code: 'F' })
}

export const override = {
  name: '刃',
  patchKit(kit, member) {
    prepareHpKit(kit, member)
    const skill = skillBySlot(kit, 'skill')
    skill.params = skill.params.map((row) => [...row, 10])
    const enhanced = skillBySlot(kit, 'enhancedBasic')
    enhanced.params = enhanced.params.map((_, i) => {
      const main = (65 + 13 * i) / 100
      return [0.1, main, main * 0.4, main, (main * 4) / 13]
    })
    const bonus = member.eidolon >= 1 ? 1.5 : 0
    enhanced.hits = [
      { scaling: 'hp', param: 1, extra: { stat: 'bladeTally', mult: bonus } },
      { scaling: 'hp', param: 2, target: 'adjacent' },
    ]
    const ultimate = skillBySlot(kit, 'ult')
    ultimate.params = ult.map((m) => [m, (m * 2) / 3, m * 0.4, m / 3, m * 0.8 + bonus, m * 0.4, 0.9])
    ultimate.hits = [
      { scaling: 'hp', param: 0, extra: { stat: 'bladeTally', param: 4 } },
      { scaling: 'hp', param: 2, target: 'adjacent', extra: { stat: 'bladeTally', param: 5 } },
    ]
    const followUp = skillBySlot(kit, 'talent')
    followUp.params = talent.map((m) => [3, m, 0.25, m])
    followUp.energyGain = 25
    followUp.hits = [{ scaling: 'hp', param: 1, target: 'aoe', dmgType: 'fua', trigger: 'bladeCharge' }]
    const technique = skillBySlot(kit, 'technique')
    technique.toughness = { aoe: 60 }
    technique.hits = [{ scaling: 'hp', param: 0, target: 'aoe', dmgType: 'technique' }]
    return kit
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { hpRatio: api.custom.hpRatio ?? 1, charge: 0, tally: 0 })
      api.addBuff({ key: 'blade:a6', stat: 'dmgBonus_fua', value: 0.2 })
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onRestored(api, { target, kind, before, after }) {
      if (target === api.index && !kind) addTally(api, (after - before) * api.stats().hp * 0.25)
    },
    onHpLoss(api, { target, amount, before, after }) {
      if (target !== api.index) return
      api.custom.charge = Math.min(api.eidolon >= 6 ? 4 : 5, api.custom.charge + 1)
      addTally(api, amount)
      if (api.eidolon >= 4 && before > 0.5 + 1e-10 && after <= 0.5 + 1e-10) {
        api.addBuff({ key: 'blade:e4', stat: 'hpPct', value: 0.2, maxStacks: 2 })
      }
    },
    actions(api) {
      if (api.getBuff('blade:hell')) return [{ code: 'A+', slot: 'enhancedBasic', spCost: 0 }]
      return api.defaults.map((a) => (a.slot === 'skill' ? { ...a, onUse: release } : a))
    },
    onAction(api) {
      const { slot, params } = api.skill
      const c = api.custom
      if (api.phase === 'before') {
        if (slot === 'skill') {
          consumeHp(api, api.index, params[0])
          api.addBuff({ key: 'blade:hell', stat: 'dmgBonus', value: params[3], duration: params[1] })
          if (api.eidolon >= 2)
            api.addBuff({ key: 'blade:e2', stat: 'critRate', value: 0.15, duration: params[1] })
        }
        if (slot === 'technique') consumeHp(api, api.index, params[1])
        if (slot === 'enhancedBasic') consumeHp(api, api.index, params[0])
        if (slot === 'ult') {
          if (c.hpRatio > 0.5) consumeHp(api, api.index, c.hpRatio - 0.5)
          else c.hpRatio += recoverable(c, 0.5 - c.hpRatio)
        }
        if (slot === 'ult' || slot === 'enhancedBasic') {
          api.addBuff({
            key: 'blade:tally',
            stat: 'bladeTally',
            value: Math.min(0.9, c.tally / api.stats().hp),
          })
        }
        return
      }
      if (slot === 'skill') {
        api.extraTurn()
        return
      }
      api.removeBuff('blade:tally')
      // Advanced_Ren Skill03_Phase02 sets HP directly, then PointB1 clears
      // 50% of CasterFinalLostHP (the capped tally used by this attack).
      if (slot === 'ult' && c.tally >= 1) c.tally = Math.min(c.tally, api.stats().hp * params[6]) * 0.5
      // The follow-up uses HealHP. The common restoration event feeds
      // both Blade's A4 and allies such as Castorice.
      if (slot === 'fua') restore(api, character(api), api.stats().hp * params[2])
      consumeAttackBuffs(api)
    },
    onAttackResolved: release,
    onEnemyAttack: release,
    onIncomingDot: release,
    onControlReleased: release,
  },
}
