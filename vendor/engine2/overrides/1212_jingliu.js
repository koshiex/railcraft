// Novaflare 3.4, skills 11212xx. https://hsr.keqingmains.com/e/jingliu/
// https://www.prydwen.gg/star-rail/characters/jingliu/
import { skillBySlot } from './_util.js'
import { inflictFreeze, clearFreeze, tickFreeze } from './_freeze.js'
import { consumeAttackBuffs, consumeHp, prepareHpKit } from './1205_blade.js'

const curve = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8125, 0.875, 0.9375, 1, 1.05, 1.1, 1.15, 1.2, 1.25]

function gainSyzygy(api) {
  const c = api.custom
  const p = api.skillOf('talent').params
  const cap = api.eidolon >= 6 ? 5 : 4
  if (c.syzygy === cap) {
    c.pierce = true
    return
  }
  c.syzygy++
  if (c.transformed || c.syzygy < p[4]) return
  c.transformed = true
  c.syzygy += p[5] + (api.eidolon >= 6 ? 2 : 0)
  api.addBuff({ key: 'jl:cr', stat: 'critRate', value: p[6] })
  api.addBuff({ key: 'jl:res', stat: 'effectRes', value: 0.35 })
  api.addBuff({ key: 'jl:ult', stat: 'dmgBonus_ult', value: 0.2 })
  if (api.eidolon >= 6) api.addBuff({ key: 'jl:e6', stat: 'resPen_Ice', value: 0.3 })
  api.advance(1)
}

export const override = {
  name: '镜流',
  patchKit(kit, member) {
    prepareHpKit(kit, member)
    const skill = skillBySlot(kit, 'skill')
    skill.params = curve.map((m) => [1.5 * m, 1])
    skill.hits = [{ scaling: 'hp', param: 0 }]
    skill.energyGain = 35
    const enhanced = skillBySlot(kit, 'enhancedSkill')
    enhanced.params = curve.map((m) => [1.5 * m, 1, 0.75 * m])
    enhanced.energyGain = 38
    const ultimate = skillBySlot(kit, 'ult')
    ultimate.params = curve.map((m) => [1.8 * m, 1, 0.9 * m, 1])
    for (const s of [enhanced, ultimate]) {
      s.hits = [
        { scaling: 'hp', param: 0 },
        { scaling: 'hp', param: 2, target: 'adjacent' },
      ]
      if (member.eidolon >= 1) s.hits.push({ scaling: 'hp', multiplier: 0.8 })
    }
    skillBySlot(kit, 'talent').params = curve.map((m) => [0.3, 0.05, 0.44 * m, 5, 2, 1, 0.3 + 0.2 * m, 20])
    return kit
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { syzygy: 0, transformed: false, losses: 0 })
      if (api.ctx.opts.techniques) {
        gainSyzygy(api)
        api.gainEnergy(api.skillOf('technique').params[5], api.index, { regen: true })
        const p = api.skillOf('technique').params
        for (let i = 0; i < api.ctx.enemyCount; i++) inflictFreeze(api, 'jingliu:freeze', p[3], i, p[4])
      }
    },
    onTargetTurn(api) {
      tickFreeze(api, { scaling: 'hp', dmgType: 'technique' }, api.skillOf('technique').name)
    },
    onReinforcement: clearFreeze,
    actions(api) {
      if (api.custom.transformed) return [{ code: 'E+', slot: 'enhancedSkill', spCost: 0 }]
    },
    onHpLoss(api) {
      const c = api.custom
      const p = api.skillOf('talent').params
      if (c.transformed) {
        api.addBuff({
          key: 'jl:moon',
          stat: 'critDmg',
          value: p[2] + (api.eidolon >= 4 ? 0.2 : 0),
          maxStacks: p[3],
        })
      }
      if (++c.losses === p[7]) {
        c.losses = 0
        gainSyzygy(api)
      }
    },
    onAction(api) {
      const c = api.custom
      const slot = api.skill.slot
      const enhanced = slot === 'enhancedSkill'
      if (api.phase === 'before') {
        if (c.pierce) {
          c.pierce = false
          api.addBuff({ key: 'jl:a6', stat: 'defIgnore', value: 0.25 })
        }
        if (enhanced) {
          c.syzygy--
          if (c.empowered) {
            c.empowered = false
            api.addBuff({ key: 'jl:e2', stat: 'dmgBonus_skill', value: 0.8 })
          }
        }
        if (enhanced || slot === 'ult') {
          if (api.eidolon >= 1) api.addBuff({ key: 'jl:e1', stat: 'critDmg', value: 0.36, duration: 1 })
          if (c.transformed) {
            const fraction = api.skillOf('talent').params[1]
            for (let j = 0; j < api.teamSize; j++) if (j !== api.index) consumeHp(api, j, fraction)
          }
        }
        return
      }
      api.removeBuff('jl:a6')
      api.removeBuff('jl:e2')
      consumeAttackBuffs(api)
      if (slot === 'ult' && api.eidolon >= 2) c.empowered = true
      if (slot === 'skill' || slot === 'ult') gainSyzygy(api)
    },
    onAttackResolved(api) {
      if (api.actor !== api.index || !['skill', 'enhancedSkill'].includes(api.skill.slot)) return
      // Queue the Ultimate inside the last enhanced turn. Its Syzygy still
      // extends Transmigration before turn-end buffs and Moonlight expire.
      const timing = api.member.policy.ultMode
      if (timing === 'asap' || (timing === 'auto' && api.custom.syzygy === 0)) api.castUlt()
    },
    onAnyTurnEnd(api) {
      const c = api.custom
      if (api.actor !== api.index || !c.transformed || c.syzygy > 0) return
      c.transformed = false
      for (const key of ['jl:cr', 'jl:res', 'jl:ult', 'jl:e6', 'jl:moon']) api.removeBuff(key)
    },
  },
}
