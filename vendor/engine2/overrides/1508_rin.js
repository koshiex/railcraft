// https://www.prydwen.gg/star-rail/characters/rin-tohsaka/
// Gem Energy from actual SP changes applies in addition to the conversion.
import { bounceParts, fate, joint } from './_fate.js'
import { livingBounce } from '../bounces.js'
import { skillBySlot } from './_util.js'

function gems(api, n) {
  api.custom.gems = Math.min(api.skillOf('talent').params[5], (api.custom.gems || 0) + n)
}

function poise(api) {
  api.addBuff({ key: 'rin:a4', stat: 'spdPct', value: 0.2, duration: 3 })
}

function enhanced(api) {
  const c = api.custom
  const rs = api.skillOf('enhancedSkill')
  const [main, per, bounce, reserve, conversion, max] = rs.params
  const cost = c.shadow ? 0 : Math.max(0, api.sp() - reserve)
  const available = c.shadow || Math.min(api.skillOf('talent').params[5], c.gems + cost * (1 + conversion))
  const repeats = Math.min(max, Math.floor(available / per))
  const hits = Array.from({ length: repeats + 1 }, (_, idx) => ({
    idx,
    scaling: 'atk',
    dmgType: 'skill',
    element: 'Quantum',
    target: idx ? 'random' : 'aoe',
    mult: idx ? bounce : main,
  }))
  const toughness = bounceParts(hits, api.ctx.enemyCount, 60)
  const payment = { ordinary: !c.shadow, spent: repeats * per }
  if (api.ctx.enemyCfg.reinforcements) {
    // The opening AoE is free. Pay only for bounces with a living target,
    // including when the last survivor falls before all Gems are spent.
    payment.spent = 0
    for (let i = 1; i < hits.length; i++) {
      const amount = toughness.parts[i].random
      toughness.parts[i] = (owner) => {
        const part = livingBounce(owner, hits[i], amount)
        if (part.hits) payment.spent += per
        return part
      }
    }
  }
  api.cast({ ...rs, spCost: cost, payment, hits, toughness }, { code: 'E+', spCost: cost })
}

export const override = fate({
  patchKit(kit, member, ctx) {
    const n = ctx?.enemyCount ?? 1
    const ult = skillBySlot(kit, 'ult')
    ult.hits = [{ target: 'single', param: 0 }]
    if (n > 1) ult.hits.push({ target: 'random', count: n - 1, param: 1 })
    // 30 on the primary, 20 on each other target (internal units x3).
    ult.toughness = { main: 30, aoe: 60 }
  },
  hooks: {
    resolveCast(api) {
      if (api.skill.slot !== 'ult' || api.ctx.enemyCount < 2) return
      const [main, others] = api.skill.hits
      const positions = Array.from({ length: api.ctx.enemyCount - 1 }, (_, i) => i + 1)
      return { ...api.skill, hits: [main, { ...others, count: 1, positions }] }
    },
    onBattleStart(api) {
      const c = api.custom
      c.archer = api.findMember(1015)
      c.shadow = 0
      gems(api, api.skillOf('talent').params[0])
      if (api.ctx.opts.techniques) gems(api, api.skillOf('technique').params[0])
      for (const index of [api.index, c.archer]) {
        if (index < 0) continue
        api.addBuff({ key: 'rin:a2:atk', stat: 'atkPct', value: 1.5 }, index)
        api.addBuff({ key: 'rin:a2:pen', stat: 'resPen_Quantum', value: 0.15 }, index)
      }
      poise(api)
      if (api.eidolon >= 2) {
        api.addBuff({ key: 'rin:e2:skill', stat: 'dmgBonus_skill', value: 0.3 })
        api.addBuff({ key: 'rin:e2:final', stat: 'finalBonus_skill', value: 0.3 }, 'team')
      }
      if (api.eidolon >= 6) api.addBuff({ key: 'rin:e6', stat: 'resPen', value: 0.2 })
    },
    actions(api) {
      const [, , , points, threshold] = api.skillOf('talent').params
      if (
        api.mode === 'basicOnly' ||
        (!api.custom.shadow && api.custom.gems < threshold && api.sp() < points)
      )
        return
      const skill = { slot: 'enhancedSkill', code: 'E+', run: enhanced }
      return api.mode === 'auto' ? [skill, { slot: 'basic', code: 'A' }] : [skill]
    },
    onSPChange(api) {
      gems(api, Math.abs(api.amount))
      const [, duration, value] = api.skillOf('talent').params
      api.addBuff(
        {
          key: 'rin:talent',
          stat: 'critDmg',
          value,
          duration,
          maxStacks: api.eidolon >= 4 && api.actor === api.index ? 2 : 1,
        },
        api.actor,
      )
    },
    onAction(api) {
      const { slot, params } = api.skill
      const c = api.custom
      if (api.phase === 'before') {
        if (slot === 'enhancedSkill') {
          if (c.shadow) c.shadow = 0
          else gems(api, api.skill.spCost * params[4])
        }
        if (slot === 'ult') {
          api.addDebuff({ key: 'rin:ult', stat: 'vuln', value: params[4], duration: params[5], scope: 'aoe' })
          api.gainSP(params[3])
          gems(api, 12 + (api.eidolon >= 6 ? 24 : 0))
        }
        return
      }
      if (slot === 'enhancedSkill') {
        const payment = api.skill.payment
        if (payment?.ordinary) {
          c.gems -= payment.spent
          if (api.eidolon >= 1 && payment.spent >= 30) c.shadow = payment.spent
        }
        poise(api)
      }
      if (api.skill.joint) api.gainSP(params[1])
      if (slot === 'ult' && api.eidolon >= 6) {
        if (!api.unit.inTurn) {
          c.nextAv = api.unit.nextAv
          api.advance(1)
        }
        api.extraTurn()
      }
    },
    onAttackResolved(api) {
      const c = api.custom
      if (c.jointUsed || api.actor !== c.archer || api.skill.id !== '101502') return
      const [a, , threshold, b] = api.skillOf('other').params
      if (api.sp() > threshold && api.forUnit(c.archer).custom.shots < 5) return
      c.jointUsed = true
      joint(api, c.archer, a, b)
    },
    onAnyTurnEnd(api) {
      if (api.actor !== api.index) return
      api.custom.jointUsed = false
      if (api.custom.nextAv != null) {
        api.unit.nextAv = Math.max(api.av(), api.custom.nextAv)
        delete api.custom.nextAv
      }
    },
  },
})
