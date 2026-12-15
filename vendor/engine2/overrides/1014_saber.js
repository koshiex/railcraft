// https://www.prydwen.gg/star-rail/characters/saber/
// White Energy is not actual Energy. A Skill must consume the cores.
import { configureUlt, fate } from './_fate.js'
import { skillBySlot } from './_util.js'

function charged(api) {
  return (
    api.custom.cores > 0 &&
    api.unit.energy + api.custom.cores * api.skillOf('talent').params[4] >= api.member.energyMax - 1e-6
  )
}

function mana(api) {
  const c = api.custom
  if (!c.mana || c.acting || c.enhanced || api.unit.energy >= api.member.energyMax || !charged(api)) return
  c.mana = false
  api.gainSP(1)
  api.advance(1)
}

function resonance(api, n) {
  const c = api.custom
  c.cores = Math.min(api.skillOf('talent').params[6], c.cores + n)
  c.accumulated = Math.min(15, c.accumulated + n)
  api.addBuff({ key: 'saber:a6', stat: 'critDmg', value: 0.04 * Math.min(8, c.accumulated) })
  if (api.eidolon >= 2) api.addBuff({ key: 'saber:e2', stat: 'defIgnore', value: 0.01 * c.accumulated })
  mana(api)
}

function ultimate(api) {
  const c = api.custom
  c.enhanced = true
  c.ultCount++
  // Already earned overflow must not be counted twice by Energy listeners.
  const bank = c.overflow
  c.overflow = 0
  api.setEnergy(api.unit.energy + bank)
  if (api.eidolon >= 4) api.addBuff({ key: 'saber:e4:stack', stat: 'resPen_Wind', value: 0.04, maxStacks: 3 })
  if (api.eidolon >= 6 && (c.ultCount - 1) % 3 === 0) api.gainEnergy(300)
  c.jointBonus = 0
}

export const override = fate({
  patchKit(kit, member, ctx) {
    const n = ctx?.enemyCount ?? 1
    configureUlt(kit, member, n)
    const basic = skillBySlot(kit, 'enhancedBasic')
    basic.hits = [{ target: 'aoe', param: 0 }]
    if (n < 3) basic.hits.push({ target: 'aoe', param: n === 2 ? 2 : 3 })
  },
  hooks: {
    onBattleStart(api) {
      const c = api.custom
      Object.assign(c, { cores: 0, accumulated: 0, ultCount: 0, mana: true, overflow: 0 })
      api.setEnergy(Math.max(api.unit.energy, api.member.energyMax * 0.6))
      api.addBuff({ key: 'saber:a2', stat: 'critRate', value: 0.2 })
      resonance(api, api.skillOf('talent').params[7])
      if (api.ctx.opts.techniques) {
        api.addBuff({ key: 'saber:technique', stat: 'atkPct', value: 0.35, duration: 2 })
        resonance(api, 2)
      }
      if (api.eidolon >= 1) api.addBuff({ key: 'saber:e1', stat: 'dmgBonus_ult', value: 0.6 })
      if (api.eidolon >= 4) api.addBuff({ key: 'saber:e4', stat: 'resPen_Wind', value: 0.08 })
      if (api.eidolon >= 6) api.addBuff({ key: 'saber:e6', stat: 'resPen_ult', value: 0.2 })
    },
    actions(api) {
      if (api.custom.enhanced) return [{ slot: 'enhancedBasic', code: 'A+' }]
    },
    onEnergyGain(api) {
      if (api.actor !== api.index) return
      const excess = Math.max(0, api.previousEnergy + api.amount - api.member.energyMax)
      api.custom.overflow = Math.min(api.eidolon >= 6 ? 200 : 120, (api.custom.overflow || 0) + excess)
      mana(api)
    },
    onAnyActionStart(api) {
      if (api.skill.slot !== 'ult') return
      const [n, , value, duration] = api.skillOf('talent').params
      api.addBuff({ key: 'saber:talent', stat: 'dmgBonus', value, duration })
      if (api.actor === api.index) api.custom.acting = true
      resonance(api, n)
    },
    onAction(api) {
      const { slot, params } = api.skill
      const c = api.custom
      if (api.phase === 'before') {
        c.acting = true
        if (slot === 'skill') {
          c.useCores = charged(api) ? c.cores : 0
          api.addBuff({ key: 'saber:skill', stat: 'critDmg', value: 0.5, duration: 2 })
        }
        if (slot === 'enhancedBasic') {
          c.enhanced = false
          c.mana = true
          resonance(api, params[1])
        }
        return
      }
      if (slot === 'skill') {
        if (c.useCores) {
          c.cores = 0
          api.gainEnergy(c.useCores * api.skillOf('talent').params[4])
          c.useCores = 0
        } else resonance(api, params[2])
      }
      if (slot === 'ult') ultimate(api)
      if (api.eidolon >= 1 && ['basic', 'enhancedBasic', 'skill'].includes(slot)) resonance(api, 1)
      c.acting = false
      mana(api)
    },
    onHit(api) {
      const { hit, result, custom: c } = api
      if (!result.factors) return
      if (hit.dmgType === 'skill' && c.useCores) {
        const extra = api.skillOf('skill').params[3] + (api.eidolon >= 2 ? 0.07 : 0)
        const factor = 1 + (c.useCores * extra) / hit.mult
        result.factors.base *= factor
        return result.total * factor
      }
      if (hit.dmgType === 'ult' && c.jointBonus) {
        result.factors.final *= c.jointBonus
        return result.total * c.jointBonus
      }
    },
  },
})
