// https://www.prydwen.gg/star-rail/characters/gilgamesh/
import { configureUlt, fate, joint } from './_fate.js'
import { levelOf, skillBySlot } from './_util.js'

function interest(api, n) {
  const c = api.custom
  const [, threshold, , speed] = api.skillOf('talent').params
  c.interest = Math.min(threshold, c.interest + n)
  if (c.interest >= threshold) c.unlocked = true
  c.totalInterest = Math.min(6, c.totalInterest + n)
  api.addBuff({ key: 'gil:interest', stat: 'spdPct', value: speed * c.interest })
  api.addBuff({ key: 'gil:a4', stat: 'critDmg', value: 0.25 * c.totalInterest })
}

function tribute(api) {
  for (const m of api.ctx.members) {
    const value = 0.2 + Math.min(1, Math.max(0, m.energyMax - 140) * 0.01)
    api.addBuff({ key: 'gil:a6:atk', stat: 'atkPct', value }, m.idx)
    api.addBuff({ key: 'gil:a6:crit', stat: 'critDmg', value }, m.idx)
  }
}

export const override = fate({
  patchKit(kit, member, ctx) {
    configureUlt(kit, member, ctx?.enemyCount ?? 1)
    if (member.eidolon >= 2) {
      const skill = skillBySlot(kit, 'skill')
      const [main, side] = skill.params[levelOf(kit, member, skill) - 1]
      skill.hits = [{ multiplier: main + 1 }, { multiplier: side + 0.5, target: 'adjacent' }]
    }
  },
  hooks: {
    onBattleStart(api) {
      const c = api.custom
      Object.assign(c, { interest: 0, totalInterest: 0, tally: 0, gold: 0, saber: api.findMember(1014) })
      tribute(api)
      if (api.eidolon >= 2) interest(api, 5)
      if (api.eidolon >= 4) api.addBuff({ key: 'gil:e4', stat: 'energyRegen', value: 0.2 })
      if (api.eidolon >= 6) api.addBuff({ key: 'gil:e6', stat: 'resPen', value: 0.2 }, 'team')
    },
    onBattleReady(api) {
      if (!api.ctx.opts.techniques) return
      interest(api, 3)
      api.cast('technique', { code: 'T' })
    },
    actions(api) {
      return api.custom.unlocked ? [{ slot: 'skill', code: 'E' }] : [{ slot: 'basic', code: 'A' }]
    },
    onAnyActionStart(api) {
      if (api.skill.slot !== 'ult') return
      const c = api.custom
      if (api.actor === api.index) {
        interest(api, api.eidolon >= 2 ? 7 : 2)
        if (c.gold) api.addBuff({ key: 'gil:gold', stat: 'critDmg_ult', value: c.gold })
        return
      }
      const [duration, , value] = api.skillOf('talent').params
      api.addBuff({ key: 'gil:burden', stat: 'dmgBonus_ult', value, duration })
      const m = api.ctx.members[api.actor]
      const spent = api.skill.ultCost ?? m.ch.ultCost ?? (m.ultResource === 'custom' ? 0 : m.energyMax)
      api.gainEnergy(0.3 * spent)
      interest(api, 2)
      if (api.eidolon >= 6) c.gold = Math.min(3, c.gold + 1)
    },
    onAction(api) {
      const { slot, params } = api.skill
      const c = api.custom
      if (api.phase === 'before') {
        if (slot === 'skill') {
          api.addBuff(
            { key: 'gil:king', stat: 'defIgnore', value: params[4], duration: params[5], tickOnCaster: true },
            api.eidolon >= 1 ? 'team' : 'self',
          )
          if (api.eidolon >= 1)
            api.addBuff({
              key: 'gil:e1',
              stat: 'atkPct',
              value: 0.6,
              duration: params[5],
              tickOnCaster: true,
            })
        }
        return
      }
      if (slot === 'skill') {
        c.interest = 0
        api.removeBuff('gil:interest')
        if (api.eidolon >= 1) api.gainEnergy(40)
      }
      if (slot === 'ult') {
        api.removeBuff('gil:gold')
        c.gold = 0
      }
      if (api.skill.joint) {
        interest(api, params[2])
        const saber = api.forUnit(c.saber)
        saber.custom.jointBonus = params[5]
        saber.gainEnergy(params[3])
      }
    },
    onAnyAction(api) {
      if (api.actor !== api.index) interest(api, 1)
      const c = api.custom
      if (
        c.saber >= 0 &&
        api.isAttack &&
        !api.skill.joint &&
        (api.actor === api.index || api.actor === c.saber)
      )
        c.tally++
    },
    onAttackResolved(api) {
      const c = api.custom
      const [a, b, , , threshold] = api.skillOf('other').params
      if (c.tally < threshold) return
      c.tally = 0
      joint(api, c.saber, a, b)
    },
  },
})
