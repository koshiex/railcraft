import { strength } from '../barriers.js'
import { store, ownAttack, actionType, turnId, debuffNote, randomTarget } from './common.js'
import { character, lowest, party, restore } from '../health.js'
import { activateIrreplaceable } from '../equipment.js'
import { debuff } from '../random.js'
import { eachImpact, tryStatus } from './statuses.js'
import { gainEnemyDream } from '../overrides/1308_acheron.js'

export const survivalRules = {}

function lowHealth(stat, threshold, bonus) {
  return (p, lc) => {
    const key = 'lc:hp:' + lc.id
    function sync(api) {
      const ratio = api.custom.hpRatio ?? 1
      if (ratio < p[threshold] - 1e-9) api.addBuff({ key, stat, value: p[bonus] })
      else api.removeBuff(key)
    }
    return {
      onBattleStart: sync,
      onHpLoss(api, e) {
        if (e.target === api.index) sync(api)
      },
      onRestored(api, e) {
        if (e.target === api.index) sync(api)
      },
      onAction(api) {
        if (api.phase === 'before') sync(api)
      },
    }
  }
}

survivalRules[20003] = { skip: [1], events: lowHealth('defPct', 1, 2) }
survivalRules[20016] = { events: lowHealth('critRate', 0, 1) }
survivalRules[21033] = {
  skip: [],
  events: (p) => ({
    onDefeat(api) {
      if (api.actor === api.index) restore(api, character(api), p[1] * api.stats().atk)
    },
  }),
  detail:
    'В режиме подкреплений владелец восстанавливает HP за каждого побеждённого им врага. Лечение зависит от текущей силы атаки.',
}
survivalRules[23002] = {
  skip: [1],
  events: (p) => ({
    onDefeat(api) {
      if (api.actor === api.index) activateIrreplaceable(api, p)
    },
  }),
  detail:
    'Лечение и бонус урона срабатывают до одного раза за ход владельца, когда он получает удар или добивает врага в режиме подкреплений.',
}
survivalRules[21038] = {
  events: (p) => ({
    onHpLoss(api, e) {
      // EquipmemtAbility 21038 counts an attack or the wearer's own
      // payment. A DoT or redistributed damage satisfies neither event.
      if (e.target !== api.index || e.before - e.after <= p[0] + 1e-9) return
      if (e.enemyDamage ? !e.attacked : e.source !== api.index) return
      const c = store(api)
      if (api.unit.turns < (c.ready ?? 0)) return
      c.ready = api.unit.turns + p[4]
      restore(api, character(api), p[2] * api.stats().hp)
      api.addBuff({ key: 'lc:flames', stat: 'dmgBonus', value: p[1], duration: p[3] })
    },
  }),
}

survivalRules[23009] = {
  skip: [2],
  events: (p) => {
    const enable = (api) => api.addBuff({ key: 'unreachable', stat: 'dmgBonus', value: p[2] })
    return {
      onHpLoss(api, e) {
        if (!e.enemyDamage && e.source === api.index && e.target === api.index) enable(api)
      },
      onEnemyAttack(api) {
        if (api.targets.includes(api.index)) enable(api)
      },
      onAnyAction(api) {
        if (ownAttack(api)) api.removeBuff('unreachable')
      },
    }
  },
}

// OnEnterBattle, HealByTargetLostHP. Wildfire checks WaveCount == 1.
function healMissing(api, ratio) {
  for (const t of party(api)) {
    const missing = 1 - (t.pool.hpRatio ?? 1)
    if (missing > 0) restore(api, t, missing * t.max * ratio)
  }
}
survivalRules[21023] = {
  events: (p) => ({
    onBattleEntry(api) {
      healMissing(api, p[0])
    },
  }),
  note: 'В начале первой волны лечит от недостающих HP. Снижение урона действует первые пять ходов каждого героя при расчёте от удара до защиты.',
}
survivalRules[23011] = {
  skip: [2],
  events: (p) => ({
    onBattleEntry(api) {
      healMissing(api, p[2])
    },
    onWaveStart(api) {
      healMissing(api, p[2])
    },
    onHpLoss(api, e) {
      if (e.target === api.index)
        api.addBuff({ key: 'eyes:loss', stat: 'dmgBonus', value: p[1], duration: p[4] }, 'team')
    },
  }),
  detail: 'Потеря HP усиливает отряд. На новой волне конус восстанавливает часть потерянных HP.',
}

survivalRules[23014] = {
  skip: [1, 2],
  events: (p) => {
    function stack(api) {
      api.addBuff({ key: 'eclipse', stat: 'dmgBonus', value: p[2], maxStacks: p[1] })
      if (api.getBuff('eclipse').stacks === p[1])
        api.addBuff({ key: 'eclipse:def', stat: 'defIgnore', value: p[3] })
    }
    return {
      onHpLoss(api, e) {
        if (!e.enemyDamage && e.target !== api.index) stack(api)
      },
      onEnemyAttack(api) {
        // OnAfterBeingAttacked fires once per ally, even through a shield.
        for (const j of api.targets) if (j !== api.index) stack(api)
      },
      onAnyAction(api) {
        if (!ownAttack(api)) return
        api.removeBuff('eclipse')
        api.removeBuff('eclipse:def')
      },
    }
  },
}

// Healing is tracked by the common health layer, including overheal. For
// Time Waits for No One the additional amount bypasses all damage buffs.
survivalRules[23013] = {
  skip: [],
  events: (p) => ({
    onRestored(api, e) {
      if (e.source !== api.index) return
      const c = store(api)
      c.recorded = (c.recorded ?? 0) + e.amount
    },
    onAnyAction(api) {
      const c = store(api)
      if (!api.isAttack || !c.recorded || c.last === turnId(api)) return
      const ref = c.recorded
      c.recorded = 0
      c.last = turnId(api)
      const position = randomTarget(api, 'Время никого не ждёт')
      api.deal({ scaling: 'true', dmgType: 'additional', mult: p[2], ref, position }, 'Время никого не ждёт')
    },
  }),
  note: 'Записанное лечение с избытком расходуется на одной цели без множителей урона. В журнале это чистый урон.',
}

function temporaryHealing(slots, i) {
  return (p) => ({
    onAnyActionStart(api) {
      if (api.actor === api.index && slots.includes(actionType(api.skill.slot)))
        api.addBuff({ key: 'lc:healing', stat: 'outgoingHeal', value: p[i] })
    },
    onAction(api) {
      if (api.phase === 'after' && slots.includes(actionType(api.skill.slot))) api.removeBuff('lc:healing')
    },
  })
}
survivalRules[20001] = { events: temporaryHealing(['skill', 'ult'], 0) }
survivalRules[21000] = { skip: [1], events: temporaryHealing(['ult'], 1) }
survivalRules[21014] = {
  skip: [],
  live: (p) => [['outgoingHeal', 1, (s) => Math.min(p[2], s.effectRes * p[1]), true]],
}
survivalRules[21055] = {
  skip: [1],
  live: (p) => [
    [
      'dmgBonus',
      p[2],
      (s, ctx, enemy, i, st) => (st.custom[ctx.members[i].charId]?.hpRatio ?? 1) >= p[1],
      false,
      true,
    ],
  ],
}

// The raw-damage pipeline also spends the remaining capacity of each shield.
const hasShield = (u) => u.buffs.some((b) => b.stat === 'shield' || b.key === 'avent:wager')
function healSelf(api, pct) {
  const t = character(api)
  restore(api, t, t.max * pct)
}
survivalRules[20010] = {
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && api.skill.slot === 'ult') healSelf(api, p[0])
    },
  }),
}
survivalRules[20017] = {
  events: (p) => ({
    onBreak(api) {
      if (api.breaker === api.index) healSelf(api, p[0])
    },
  }),
}
survivalRules[21039] = {
  skip: [1],
  live: (p) => [['dmgBonus', 1, (s) => Math.min(p[3], Math.floor(s.def / p[1]) * p[2]), true]],
}
survivalRules[21043] = {
  skip: [1],
  live: (p) => [['dmgBonus', p[1], (s, ctx, enemy, i, st) => st.units.filter(hasShield).length]],
}
survivalRules[21053] = {
  live: (p) => [['dmgBonus', p[1], (s, ctx, enemy, i, st) => hasShield(st.units[i]), false, true]],
  note: 'Бонус урона требует щита на получателе. В режиме урона до защиты повышает прочность щитов владельца.',
}
survivalRules[24002] = {
  skip: [],
  events: (p) => ({
    onEnemyAttack(api) {
      if (!api.targets.includes(api.index) || hasShield(api.unit)) return
      const c = store(api)
      if (api.unit.turns < (c.ready ?? 0)) return
      c.ready = api.unit.turns + p[3]
      api.addBuff({
        key: 'lc:texture',
        stat: 'shield',
        value: strength(api, p[1] * api.stats().hp),
        duration: p[2],
      })
    },
  }),
  note: 'Учтены получение щита, длительность и перезарядка. Со щитом получение урона уменьшается в режиме удара до защиты.',
}

survivalRules[21016] = {
  skip: [],
  events: (p) => ({
    onEnemyAttack(api) {
      if (!api.targets.includes(api.index)) return
      const position = api.attacker ?? 0
      if (!debuff(api, 'Тренд · горение', p[1], 'burn', api.entry, position)) return
      const key = 'lc:trend:' + api.index
      const hit = {
        target: 'single',
        dmgType: 'dot',
        scaling: 'def',
        element: 'Fire',
        mult: p[2],
        position,
        dotKey: key,
      }
      const dots = api.enemy().dots
      const old = dots.find((d) => d.key === key && d.position === position)
      if (old) old.remaining = p[3]
      else dots.push({ key, position, hit, remaining: p[3], owner: api.index, name: 'Горение' })
      api.markDebuff()
      api.inflicted(position, key)
      gainEnemyDream(api, position)
    },
  }),
  note: debuffNote,
}

survivalRules[21030] = {
  skip: [],
  events: (p) => ({
    onAnyAction(api) {
      if (!ownAttack(api) || api.skill.slot !== 'ult') return
      const aoe = api.skill.hits.some((h) => h.target === 'aoe')
      api.deal(
        { scaling: 'def', dmgType: 'ult', mult: p[1], target: aoe ? 'aoe' : 'single' },
        'Это я!',
        api.entry,
      )
    },
  }),
  note: 'Добавка от защиты считается отдельной частью сверхспособности, один раз на цель.',
}

// Preservation and Remembrance alternate wearers.
survivalRules[23023] = {
  skip: [1, 2],
  events: (p) => ({
    onShielded(api, e) {
      if (e.source === api.index)
        api.addBuff({ key: 'lc:destiny', stat: 'critDmg', value: p[1], duration: p[2] })
    },
    onAction(api) {
      if (!api.isFua) return
      if (api.phase === 'before') store(api).destiny = []
      else {
        if (!api.state.rng)
          api.addDebuff({ key: 'lc:destiny:vuln', stat: 'vuln', value: p[4], duration: p[5] })
        delete store(api).destiny
      }
    },
    onHit(api) {
      const seen = store(api).destiny
      if (!api.state.rng || !seen) return
      eachImpact(api, (i, count) => {
        if (seen[i]) return
        for (let n = 0; n < count; n++) {
          if (!tryStatus(api, 'Судьба · уязвимость', p[3], i)) continue
          seen[i] = true
          if (i === 0) api.addDebuff({ key: 'lc:destiny:vuln', stat: 'vuln', value: p[4], duration: p[5] })
          break
        }
      })
    },
  }),
  note: debuffNote,
}
survivalRules[23051] = {
  skip: [1, 2],
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'after' || api.skill.slot !== 'ult') return
      const all = party(api)
      const atk = api.stats().atk
      for (const t of all) restore(api, t, p[4] * atk)
      restore(api, lowest(all.filter((t) => !t.kind)), p[5] * atk)
      for (const m of api.ctx.members) {
        const active =
          api.state.custom[m.charId]?.sprite ||
          api.state.custom[1414]?.bondmate === m.idx ||
          ['1112', '1204', '1222'].includes(m.charId)
        api.addBuff(
          { key: 'dan:cone', stat: 'dmgBonus', value: p[1] + (active ? p[2] : 0), duration: p[3] },
          m.idx,
        )
      }
    },
  }),
  note: 'Состояние призыва проверяется в момент сверхспособности. Дополнительное лечение получает герой с наименьшей долей HP.',
}
