import { store, ownAttack, oneAlly, actionType, regen, turnId, choose } from './common.js'
import { allyCast } from '../relic-events.js'

export const resourceRules = {}

// Past and Future / But the Battle Isn't Over. A turn buff cannot be applied
// at skill cast to a predetermined ally: the next actor may change after AA.
// https://hsr.keqingmains.com/bronya/
function nextAlly(p, lc) {
  const bronya = lc.id === '23003'
  const key = 'lc:next:' + lc.id
  return {
    onAction(api) {
      if (api.phase !== 'after') return
      const c = store(api)
      if (api.skill.slot === 'skill') c.pending = true
      if (bronya && api.skill.slot === 'ult' && allyCast(api.member, api.skill)) {
        if (!c.spCooldown) api.gainSP(1)
        c.spCooldown = !c.spCooldown
      }
    },
    onAnyTurnStart(api) {
      const c = store(api)
      if (!c.pending || api.actor === api.index) return
      c.pending = false
      c.recipient = api.actor
      api.addBuff({ key, stat: 'dmgBonus', value: p[bronya ? 1 : 0] }, api.actor)
    },
    onAnyTurnEnd(api) {
      const c = store(api)
      if (c.recipient !== api.actor) return
      api.removeBuff(key, api.actor)
      delete c.recipient
    },
  }
}
resourceRules[21025] = { events: nextAlly }
resourceRules[23003] = { skip: [1, 2], events: nextAlly }
resourceRules[23034] = {
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'after' || !oneAlly(api)) return
      const c = store(api)
      regen(api, p[0])
      api.addBuff({ key: 'lc:hymn', stat: 'dmgBonus', value: p[1], duration: p[3], maxStacks: p[2] }, 'ally')
      c.hymns = ((c.hymns ?? 0) + 1) % p[4]
      if (c.hymns === 0) api.gainSP(1)
    },
  }),
}
resourceRules[23048] = {
  skip: [1, 2],
  events: (p) => ({
    onAnyAction(api) {
      if (api.actor !== api.index) return
      if (api.skill.slot === 'ult' && api.isAttack) api.gainSP(p[2])
      if (api.skill.slot === 'skill' && oneAlly(api))
        api.addBuff({ key: 'lc:gold', stat: 'dmgBonus_skill', value: p[3], duration: p[4] }, 'ally')
    },
  }),
}

resourceRules[23038] = {
  skip: [1, 2, 3],
  events: (p) => {
    function presage(api, start) {
      regen(api, p[start ? 4 : 1])
      api.addBuff(
        { key: 'lc:presage', stat: 'critDmg', value: p[3], duration: p[start ? 5 : 2], tickOnCaster: true },
        'team',
      )
    }
    return {
      onBattleStart(api) {
        presage(api, true)
      },
      onAnyAction(api) {
        if (api.actor === api.index && api.isFua) presage(api, false)
      },
    }
  },
}

resourceRules[23021] = {
  skip: [1, 2, 3],
  events: (p) => {
    function mask(api, duration) {
      const c = store(api)
      c.until = Math.max(c.until ?? 0, api.unit.turns + duration)
      api.addBuff({ key: 'lc:mask:rate', stat: 'critRate', value: p[4] }, 'allies')
      api.addBuff({ key: 'lc:mask:damage', stat: 'critDmg', value: p[1] }, 'allies')
    }
    return {
      onBattleStart(api) {
        mask(api, p[5])
      },
      onSPRecovery(api) {
        const c = store(api)
        c.flame = (c.flame ?? 0) + api.amount
        if (c.flame < p[3]) return
        c.flame %= p[3]
        mask(api, p[2])
      },
      onAnyTurnEnd(api) {
        if (api.actor !== api.index || store(api).until !== api.unit.turns) return
        api.removeBuff('lc:mask:rate', 'allies')
        api.removeBuff('lc:mask:damage', 'allies')
      },
    }
  },
}
resourceRules[21011] = {
  events: (p) => ({
    onBattleStart(api) {
      api.addBuff(
        { key: 'lc:planetary:' + api.index, stat: 'dmgBonus_' + api.member.element, value: p[0] },
        'team',
      )
    },
  }),
}
function drawReceipt(api) {
  const c = store(api)
  if (api.phase !== 'before' || !c.draws) return
  ;(api.entry.checks ??= []).push(...c.draws)
  delete c.draws
}
resourceRules[21032] = {
  events: (p) => {
    const stats = ['atkPct', 'critDmg', 'energyRegen']
    function rotate(api) {
      const active = (api.shared.moon ??= {})
      const previous = active[api.index]?.choice
      const choice = api.state.rng
        ? choose(
            api,
            'moon',
            [0, 1, 2].filter((n) => n !== previous),
            (n) => 'Луна · ' + ['сила атаки', 'критический урон', 'восстановление энергии'][n],
          )
        : ((previous ?? -1) + 1) % 3
      active[api.index] = { choice, value: p[choice] }
      // Only the rolling holder changes its choice. Re-evaluate overlapping
      // effects so another holder's previous buff is not removed by accident.
      for (const n of [previous, choice]) {
        if (n == null) continue
        const stat = stats[n]
        const key = 'lc:moon:' + stat
        const value = Math.max(0, ...Object.values(active).map((b) => (b.choice === n ? b.value : 0)))
        if (value) api.addBuff({ key, stat, value }, 'team')
        else api.removeBuff(key, 'team')
      }
    }
    return { onBattleStart: rotate, onTurnStart: rotate, onAction: drawReceipt }
  },
  note: 'В сериях бонус выбирается случайно и не повторяется дважды подряд. В обычном расчёте бонусы чередуются.',
}
resourceRules[21046] = {
  skip: [1],
  events: (p) => ({
    onBattleStart(api) {
      for (const m of api.ctx.members) {
        if (api.getBuff('lc:bloom', m.idx)?.value >= p[1]) continue
        if (api.ctx.members.some((other) => other !== m && other.ch.path === m.ch.path))
          api.addBuff({ key: 'lc:bloom', stat: 'critDmg', value: p[1] }, m.idx)
      }
    },
  }),
}
resourceRules[21036] = {
  events: (p) => ({
    onAction(api) {
      const type = actionType(api.skill.slot)
      if (api.phase !== 'after' || !type) return
      api.removeBuff('lc:dreamville', 'team')
      api.addBuff({ key: 'lc:dreamville', stat: 'dmgBonus_' + type, value: p[0] }, 'team')
    },
  }),
}

resourceRules[21018] = {
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && api.skill.slot === 'ult')
        for (let j = 0; j < api.teamSize; j++) api.advance(p[0], j)
    },
  }),
}
resourceRules[20015] = {
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && actionType(api.skill.slot) === 'basic') api.advance(p[0])
    },
  }),
}

// https://hsr.keqingmains.com/q/feixiao-quickguide/
// Special resources are not Energy. Those holders remain eligible even
// when their own gauge is full. gainEnergy handles a wasted/restored proc.
resourceRules[21021] = {
  events: (p) => ({
    onTurnStart(api) {
      const c = store(api)
      const eligible = []
      for (let j = 0; j < api.teamSize; j++) {
        const i = ((api.state.rng ? 0 : (c.next ?? 0)) + j) % api.teamSize
        const m = api.ctx.members[i]
        if (i !== api.index && (m.ultResource === 'custom' || api.state.units[i].energy < m.energyMax * p[0]))
          eligible.push(i)
      }
      if (!eligible.length) return
      const i = api.state.rng
        ? choose(api, 'exchange', eligible, (j) => 'Равноценный обмен · позиция ' + (j + 1))
        : eligible[0]
      api.gainEnergy(p[1], i, { regen: true })
      c.next = i + 1
    },
    onAction: drawReceipt,
  }),
  note: 'В сериях получатель энергии выбирается случайно, в обычном расчёте по очереди. Герои с особым ресурсом тоже могут быть выбраны.',
}

function energyPerTurn(api, amount, limit = 1) {
  const c = store(api)
  const turn = turnId(api)
  if (c.turn !== turn) {
    c.turn = turn
    c.gains = 0
  }
  if (c.gains >= limit) return
  c.gains++
  regen(api, amount)
}
resourceRules[20012] = {
  events: (p) => ({
    onAnyAction(api) {
      if (ownAttack(api)) energyPerTurn(api, p[0])
    },
    onEnemyAttack(api) {
      if (api.targets.includes(api.index)) energyPerTurn(api, p[0])
    },
  }),
}
resourceRules[20013] = {
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && actionType(api.skill.slot) === 'skill') energyPerTurn(api, p[0])
    },
  }),
}
resourceRules[21004] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (ownAttack(api)) energyPerTurn(api, p[1])
    },
  }),
}
resourceRules[21048] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (ownAttack(api) && (api.enemy().broken || api.ctx.enemyCfg.alwaysBroken))
        energyPerTurn(api, p[1], p[2])
    },
  }),
}
function reducedDef(api) {
  return (
    api.ctx.enemyCfg.extraDefShred > 0 ||
    api.enemy().debuffs.some((b) => b.stat === 'defShred' && b.value > 0)
  )
}
resourceRules[22000] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (ownAttack(api) && reducedDef(api)) regen(api, p[1])
    },
  }),
}

resourceRules[23026] = {
  events: (p) => ({
    onAnyAction(api) {
      if (api.isAttack)
        api.addBuff({ key: 'lc:cantillation', stat: 'energyRegen', value: p[0], maxStacks: p[1] })
    },
    onAction(api) {
      if (api.skill.slot !== 'ult' || api.phase !== 'before') return
      api.removeBuff('lc:cantillation')
      api.addBuff({ key: 'lc:cadenza:atk', stat: 'atkPct', value: p[3], duration: p[4] })
      api.addBuff(
        { key: 'lc:cadenza:damage', stat: 'dmgBonus', value: p[2], duration: p[4], tickOnCaster: true },
        'team',
      )
    },
  }),
}
