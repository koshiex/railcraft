import { store, ownAttack, actionType, turnId, timed, regen } from './common.js'
import { hpFraction, targetsHit } from '../overrides/_erudition.js'
import { affectedPositions, attackPositions } from '../targets.js'
import { perEnemy } from '../equipment.js'

export const statRules = {}

const hpNote =
  'Бонус зависит от HP каждого противника. Без заданного максимума HP цель считается полностью здоровой.'
const defeatDetail = 'Бонус за добивание срабатывает в режиме подкреплений, если цель победил сам владелец.'
const lowTarget = (p) =>
  perEnemy((s, ctx, enemy, i, state, owner, pos) => hpFraction({ ctx, state }, pos) <= p[1])
statRules[21012] = {
  skip: [],
  live: (p) => [
    [
      'dmgBonus',
      p[1],
      perEnemy(
        (s, ctx, enemy, i, state, owner, pos) =>
          hpFraction({ ctx, state }, pos) >= (state.custom[ctx.members[i].charId]?.hpRatio ?? 1),
      ),
    ],
  ],
  note: hpNote,
}
statRules[20009] = {
  live: (p) => [
    [
      'dmgBonus',
      p[1],
      perEnemy((s, ctx, enemy, i, state, owner, pos) => hpFraction({ ctx, state }, pos) > p[0]),
    ],
  ],
  note: hpNote,
}
statRules[21006] = { skip: [1], live: (p) => [['dmgBonus_fua', p[2], lowTarget(p)]], note: hpNote }
// Each defeated position fires once, even on a multi-target attack.
// The magnitude and duration are consecutive parameters for these cones.
function afterDefeat(stat, index) {
  return (p, lc) => ({
    onDefeat(api) {
      if (api.actor !== api.index) return
      api.addBuff({ key: 'lc:defeat:' + lc.id, stat, value: p[index], duration: p[index + 1] })
    },
  })
}
statRules[20007] = { events: afterDefeat('atkPct', 0), detail: defeatDetail }
statRules[20014] = { events: afterDefeat('spdPct', 0), detail: defeatDetail }
statRules[21019] = { skip: [1], events: afterDefeat('critRate', 1), detail: defeatDetail }
statRules[21020] = { skip: [1], events: afterDefeat('critDmg', 1), detail: defeatDetail }
statRules[24001] = {
  skip: [1],
  live: (p) => [['critRate', p[2], lowTarget(p)]],
  events: afterDefeat('atkPct', 3),
  note: hpNote + ' ' + defeatDetail,
}
statRules[21027] = {
  skip: [1],
  events: (p) => ({
    onDefeat(api) {
      if (api.actor === api.index)
        api.addBuff({ key: 'lc:breakfast', stat: 'atkPct', value: p[1], maxStacks: p[2] })
    },
  }),
  detail:
    'В режиме подкреплений владелец получает постоянный бонус атаки за каждого побеждённого им врага, максимум три раза.',
}

statRules[21003] = { skip: [1], live: (p) => [['critRate', p[1], (s, ctx) => ctx.enemyCount <= 2]] }
statRules[21017] = {
  skip: [],
  live: (p) =>
    ['basic', 'skill'].map((t) => [
      'dmgBonus_' + t,
      p[1],
      (s, ctx, enemy, i, st) => st.units[i].energy >= ctx.members[i].energyMax,
    ]),
}

statRules[24000] = {
  events: (p) => ({
    onAnyActionStart(api) {
      if (ownAttack(api)) api.addBuff({ key: 'lc:aeon', stat: 'atkPct', value: p[0], maxStacks: p[1] })
    },
    onBreak(api) {
      if (api.breaker === api.index)
        api.addBuff({ key: 'lc:aeon:break', stat: 'dmgBonus', value: p[2], duration: p[3] })
    },
  }),
}
statRules[23015] = {
  skip: [1, 2],
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'before' || actionType(api.skill.slot) !== 'basic') return
      const timing = { duration: p[1], maxStacks: p[2] }
      const count = api.getBuff('lc:dragon:energy')?.stacks ?? 0
      api.addBuff({ ...timing, key: 'lc:dragon:atk', stat: 'atkPct', value: p[3] })
      api.addBuff({ ...timing, key: 'lc:dragon:energy', stat: 'energyRegen', value: p[4] })
      // The engine takes its ERR snapshot before these "when using" procs.
      if (count < p[2]) api.gainEnergy(api.skill.energyGain * p[4])
    },
  }),
}
function onUlt(stat) {
  return (p, lc) => ({
    onAction(api) {
      if (api.phase === 'before' && api.skill.slot === 'ult')
        api.addBuff({ key: 'lc:ult:' + lc.id, stat, value: p[1], duration: p[2] })
    },
  })
}
statRules[21042] = { skip: [1], events: onUlt('critRate') }
// Solitary Healing checks the DoT source, independently of who defeated
// the enemy. Arcana has its own position-indexed stack counter. Generic
// DoTs may cover an area, while Break DoTs have an explicit position.
function afflictedByWearer(api) {
  if (api.custom.arcana?.[api.position] > 0) return true
  return api.enemy().dots.some((dot) => {
    if (dot.owner !== api.index) return false
    const hit = dot.hit ?? api.member.skills[dot.skillSlot]?.hits[dot.hitIdx]
    return affectedPositions(api.ctx.enemyCount, hit?.target, dot.position ?? hit?.position).includes(
      api.position,
    )
  })
}
statRules[24003] = {
  skip: [1, 2],
  events: (p, lc) => ({
    ...onUlt('dmgBonus_dot')(p, lc),
    onDefeat(api) {
      if (api.member.ultResource !== 'custom' && afflictedByWearer(api)) regen(api, p[3])
    },
  }),
  detail:
    'В режиме подкреплений владелец получает энергию за каждого побеждённого врага, на которого он наложил периодический урон. Добить цель может любой союзник.',
}

statRules[24004] = {
  skip: [1, 2],
  events: (p) => ({
    onAnyAction(api) {
      if (!ownAttack(api)) return
      const count = Math.min(5, targetsHit(api))
      api.addBuff({ key: 'lc:calculus:atk', stat: 'atkPct', value: p[1] * count })
      if (count >= p[2])
        api.addBuff({ key: 'lc:calculus:speed', stat: 'spdPct', value: p[3], duration: p[4] })
    },
  }),
  note: 'Для рикошетов без позиций известна только одна гарантированная цель.',
}
statRules[21040] = {
  skip: [1],
  events: (p) => ({
    onAnyActionStart(api) {
      if (!ownAttack(api)) return
      const e = api.member.element
      const weak = attackPositions(api).filter(
        (position) =>
          api.ctx.foes[position].weak[e] ||
          api.enemy(position).debuffs.some((b) => b.stat === 'weak_' + e && b.value > 0),
      )
      if (weak.length >= 2) {
        api.addBuff({ key: 'lc:cosmos', stat: 'critDmg', value: p[1], duration: p[2] })
      }
    },
  }),
  note: 'Учитываются уязвимости каждой цели в начале атаки. Для отскоков без позиций известна только одна гарантированная цель.',
}

statRules[20020] = { events: timed('ult', 'atkPct', 'before', 'self', 0, 1) }
statRules[21045] = { skip: [1], events: timed('ult', 'spdPct') }
statRules[22001] = { skip: [1], events: timed('skill', 'outgoingHeal', 'before') }
statRules[22002] = { skip: [1], events: timed('ult', 'dmgBonus') }
statRules[22005] = {
  skip: [1],
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && actionType(api.skill.slot) === 'skill')
        api.addBuff({ key: 'lc:victual', stat: 'atkPct', value: p[1], maxStacks: p[2] })
    },
  }),
}
statRules[22003] = {
  skip: [1],
  events: (p) => {
    function refresh(api, event) {
      if (event.target !== api.index || event.kind || event.before === event.after) return
      const c = store(api)
      if (c.last === turnId(api)) return
      c.last = turnId(api)
      api.addBuff({ key: 'lc:ninja:cd', stat: 'critDmg', value: p[1], duration: p[2] })
    }
    return {
      onHpLoss: refresh,
      onRestored: refresh,
    }
  },
}
statRules[22004] = {
  skip: [1],
  live: (p) => [
    [
      'dmgBonus',
      p[1],
      perEnemy((s, ctx, enemy, i, st, owner, pos) => {
        const types = ['Fire', 'Wind', 'Ice', 'Thunder', 'Quantum', 'Physical', 'Imaginary']
        return types.filter((e) => ctx.foes[pos].weak[e] || enemy['weak_' + e]).length
      }),
    ],
  ],
}
