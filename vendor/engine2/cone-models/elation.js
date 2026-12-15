import { store, oneAlly, turnId, timed } from './common.js'
import { allyCast } from '../relic-events.js'

export const elationRules = {}

// Elation skills can occur inside and outside an Aha Instant. Only Sneering
// depends on the Instant itself. Keep signature models in the original
// overrides for characters that can also spend substitute skill points.
elationRules[20023] = { live: (p) => [['elation', p[0], (s, ctx, enemy, i, st) => !!st.shared.inMoment]] }
elationRules[20024] = { live: (p) => [['critDmg', p[1], (s, ctx, enemy, i, st) => st.shared.joke >= p[0]]] }
elationRules[21064] = {
  skip: [],
  events: (p) => ({
    onAction(api) {
      if (api.skill.slot === 'elation' && api.phase === 'before')
        api.addDebuff({ key: 'lc:mushy', stat: 'vuln_elation', value: p[1], duration: p[2] })
    },
  }),
}
elationRules[21065] = {
  skip: [1],
  events: (p) => ({
    onAction(api) {
      if (api.skill.slot === 'elation' && api.phase === 'before')
        api.addBuff({ key: 'lc:luck', stat: 'elation', value: p[1], maxStacks: p[2] })
    },
  }),
}
elationRules[21066] = {
  skip: [1],
  events: (p) => ({
    onAction(api) {
      if (api.skill.slot !== 'elation') return
      if (api.phase === 'before') api.addBuff({ key: 'lc:getaway', stat: 'defIgnore', value: p[1] })
      else api.removeBuff('lc:getaway')
    },
  }),
}
elationRules[22007] = { skip: [1], events: timed('ult', 'elation', 'after', 'team') }
elationRules[22009] = {
  events: (p) => ({
    onBattleStart(api) {
      const count = api.ctx.members.filter((m) => m.ch.path === 'Elation').length
      api.addBuff({
        key: 'lc:worlds-end',
        stat: 'critDmg',
        value: p[0] * count + (api.findMember('1511') >= 0 ? p[1] : 0),
      })
    },
  }),
}
elationRules[24006] = {
  skip: [1],
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && oneAlly(api))
        api.addBuff({ key: 'lc:blessings', stat: 'elation', value: p[1], duration: p[2] }, 'ally')
    },
  }),
}
elationRules[23053] = {
  skip: [2, 3],
  events: (p) => ({
    onSPChange(api) {
      if (api.index !== api.actor || api.amount >= 0) return
      const c = store(api)
      if (c.turn !== turnId(api)) {
        c.turn = turnId(api)
        c.spent = 0
      }
      c.spent -= api.amount
      const total = Math.min(p[4], (c.total ?? 0) - api.amount)
      c.total = total
      api.addBuff({ key: 'lc:promo:def', stat: 'defIgnore_elation', value: p[5] * total })
      if (c.spent >= p[6]) api.addBuff({ key: 'spx:promo', stat: 'elation', value: p[3] }, 'team')
    },
  }),
  note: 'Для других носителей считается фактический расход очков навыков. Заменители учтены в персональной модели носителя.',
}
elationRules[23054] = {
  skip: [1, 2, 3, 4, 5],
  events: (p) => {
    function fortune(api) {
      const timing = { duration: p[3], tickOnCaster: true }
      for (const [stat, value] of [
        ['critRate', p[1]],
        ['critDmg', p[2]],
        ['energyRegen', p[4]],
      ]) {
        api.addBuff(
          { ...timing, key: 'lc:fortune:' + stat, stat, value },
          stat === 'energyRegen' ? 'self' : 'team',
        )
      }
    }
    return {
      onBattleStart(api) {
        fortune(api)
        api.gainEnergy(p[5])
      },
      onAction(api) {
        if (api.phase === 'before' && api.skill.slot === 'ult' && allyCast(api.member, api.skill))
          fortune(api)
      },
    }
  },
}

// Elation signatures with restrictions on who can trigger them. In the
// current roster only Pearl uses a party-wide Elation Skill. Only Silver
// Wolf LV.999 has a self-targeted Ultimate. Aha's Skill has a single other
// ally as recipient. Other wearers keep the unconditional stats only.
elationRules[23055] = {
  skip: [1, 2],
  detail: 'Бонус защиты учтён. Дополнительное условие требует навыка Радости по всем союзникам.',
}
elationRules[23057] = {
  skip: [1],
  detail:
    'Скорость и игнорирование защиты для урона Радости учтены. Дополнительный эффект требует сверхспособности на себя.',
  events: (p) => ({
    onBattleStart(api) {
      api.addBuff({ key: 'lc:cosmic', stat: 'defIgnore_elation', value: p[1] })
    },
  }),
}
elationRules[23058] = {
  skip: [2, 3],
  events: (p) => ({
    onBattleStart(api) {
      const excess = Math.max(0, Math.min(api.member.energyMax - p[4], p[6]))
      if (excess >= 10)
        api.addBuff({ key: 'lc:flowers', stat: 'energyRegen', value: p[5] * Math.floor(excess / 10) })
    },
    onAction(api) {
      if (api.phase === 'before' && api.skill.slot === 'elation')
        api.addDebuff({ key: 'lc:flowers:vuln', stat: 'vuln', value: p[1], duration: p[2] })
    },
  }),
}
elationRules[23064] = {
  skip: [1, 2, 3],
  events: (p) => ({
    onBattleStart(api) {
      api.gainSP(1)
    },
    onAction(api) {
      if (api.skill.slot !== 'elation') return
      const c = store(api)
      if (api.phase === 'before') {
        api.addBuff({ key: 'lc:surf:speed', stat: 'spdPct', value: p[1] })
        if (c.previous && c.previous !== api.skill.id)
          api.addBuff({ key: 'lc:surf:elation', stat: 'elation', value: p[2] })
        c.previous = api.skill.id
      } else {
        c.count = ((c.count ?? 0) + 1) % p[3]
        if (c.count === 0) api.gainSP(1)
      }
    },
  }),
  note: 'Разные навыки Радости различаются по идентификатору навыка.',
}
elationRules[23065] = {
  skip: [1],
  detail: 'Бонус скорости учтён. Другие эффекты требуют навыка на одного другого союзника.',
}
