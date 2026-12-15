import { store, ownAttack, actionType, regen, turnId, spentEnergy, erudition } from './common.js'

export const eruditionRules = {}

// Alternate wearers. The owners table routes specialists to their original
// overrides. Never reapply those same effects through a secondary route.

function energyBonus(stat, index) {
  return (p) => ({
    onBattleStart(api) {
      if (api.member.ultResource === 'custom') return
      api.addBuff({
        key: 'lc:energy:bonus',
        stat,
        value: p[index] * Math.min(p[index + 1], api.member.energyMax),
      })
    },
  })
}
eruditionRules[21034] = { events: energyBonus('dmgBonus', 0) }
eruditionRules[23018] = { skip: [], events: energyBonus('dmgBonus_ult', 1) }
eruditionRules[23000] = {
  events: (p) => {
    function formation(api) {
      api.addBuff({ key: 'lc:milky', stat: 'atkPct', value: p[1] * Math.min(5, api.ctx.enemyCount) })
    }
    return {
      onBattleStart: formation,
      onFormationChange: formation,
      onBreak(api) {
        api.addBuff({ key: 'lc:milky:break', stat: 'dmgBonus', value: p[0], duration: 1 })
      },
    }
  },
}
eruditionRules[23010] = {
  skip: [3],
  events: (p) => ({
    onAnyActionStart(api) {
      if (api.actor !== api.index || !api.isFua || !store(api).somnus) return
      store(api).somnus = false
      api.addBuff({ key: 'lc:somnus', stat: 'dmgBonus_fua', value: p[2] })
    },
    onAnyAction(api) {
      if (api.actor !== api.index) return
      if (api.isFua) api.removeBuff('lc:somnus')
      if (['skill', 'ult'].includes(actionType(api.skill.slot))) store(api).somnus = true
    },
  }),
}
eruditionRules[23028] = {
  skip: [1, 2],
  live: (p) => [
    [
      'dmgBonus_fua',
      p[3],
      (s) => Math.max(0, Math.min(p[4], Math.floor((s.critDmg - p[1] + 1e-9) / p[2]))),
      true,
    ],
  ],
  events: (p) => {
    function hope(api) {
      for (const type of ['ult', 'fua'])
        api.addBuff({ key: 'lc:hope:' + type, stat: 'defIgnore_' + type, value: p[5], duration: p[6] })
    }
    return {
      onBattleStart: hope,
      onAction(api) {
        if (api.phase === 'after' && actionType(api.skill.slot) === 'basic') hope(api)
      },
    }
  },
}
eruditionRules[23033] = {
  skip: [2],
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'after') return
      const c = store(api)
      const type = actionType(api.skill.slot)
      if (type === 'ult') c.raiton = 2
      if (type === 'basic' && c.raiton && --c.raiton === 0) api.advance(p[2])
    },
  }),
}
eruditionRules[23037] = {
  skip: [3],
  events: (p) => ({
    onAction(api) {
      if (api.skill.slot === 'ult' && api.phase === 'after' && spentEnergy(api) >= p[2]) api.gainSP(1)
    },
  }),
}
eruditionRules[23041] = {
  live: (p) => [
    [
      'dmgBonus',
      p[2],
      (s, ctx, enemy, i, st) => st.enemy.debuffs.some((b) => b.src === i && b.stat.startsWith('weak_')),
    ],
  ],
  events: (p) => ({
    onTurnStart(api) {
      if (!erudition.includes(api.member.charId)) regen(api, p[4])
    },
    onAnyActionStart(api) {
      if (!ownAttack(api) || erudition.includes(api.member.charId)) return
      api.addDebuff({ key: 'er:flames', stat: 'defShred', value: p[1], duration: p[3] })
    },
  }),
}
// Only Himeko • Nova has an Assist Skill. The unconditional DEF ignore
// remains in effects.js, no fabricated battle-start energy for other units.
eruditionRules[23060] = {
  skip: [1, 2, 3],
  detail: 'Игнорирование защиты учтено. Остальные эффекты требуют вспомогательного навыка.',
}
eruditionRules[23061] = {
  skip: [1, 2],
  events: (p) => ({
    onSPChange(api) {
      if (api.amount >= 0) return
      const c = store(api)
      if (c.turn !== turnId(api)) {
        c.turn = turnId(api)
        c.spent = {}
      }
      c.spent[api.actor] = (c.spent[api.actor] ?? 0) - api.amount
      if (c.spent[api.actor] < p[2]) return
      const timing = { duration: p[3], tickOnCaster: true }
      api.addBuff({ ...timing, key: 'fate:stars:def', stat: 'defIgnore', value: p[4] }, 'team')
      api.addBuff({ ...timing, key: 'fate:stars:skill', stat: 'dmgBonus_skill', value: p[1] })
    },
  }),
}
