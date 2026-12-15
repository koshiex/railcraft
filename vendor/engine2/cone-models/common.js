import { uniform } from '../random.js'
import { attackPositions } from '../targets.js'
import { allyCast } from '../relic-events.js'

// A single shared, per-holder store keeps branches independent when the
// rotation search clones a state.
export function store(api) {
  return (api.custom.cone ??= {})
}
export function ownAttack(api) {
  return api.actor === api.index && api.isAttack
}

export function oneAlly(api) {
  return allyCast(api.member, api.skill) === 'ally'
}
export function actionType(slot) {
  return { basic: 'basic', enhancedBasic: 'basic', skill: 'skill', enhancedSkill: 'skill', ult: 'ult' }[slot]
}
export function regen(api, value) {
  api.gainEnergy(value, api.index, { regen: true })
}

// Check once per actual turn. Extra actions like Qingque's skill draw do
// not start another turn, but counters can occur during other actors' turns.
export function turnId(api) {
  return api.state.units.reduce((n, u) => n + u.turns, api.enemy().turns)
}

// Timed bonuses for one ability. "When using" applies to the triggering
// action, "after using" starts on completion. Never leak these into battle start.
export function timed(slot, stat, phase = 'after', target = 'self', value = 1, duration = 2) {
  return (p, lc) => ({
    onAction(api) {
      if (api.phase !== phase || actionType(api.skill.slot) !== slot) return
      api.addBuff({ key: 'lc:timed:' + lc.id, stat, value: p[value], duration: p[duration] }, target)
    },
  })
}

export const debuffNote =
  'В сериях учитываются шанс попадания эффектов и сопротивление противника. В обычном расчёте ослабление считается успешным.'

export function spentEnergy(api) {
  if (api.member.ultResource === 'custom') return 0
  return api.skill.ultCost ?? api.member.ch.ultCost ?? api.member.energyMax
}

export const erudition = ['1003', '1013', '1201', '1302', '1314', '1401', '1405']

// The chance shown for a categorical draw is the probability of the
// chosen outcome. A turn-start result belongs to the next action receipt.
export function choose(api, channel, pool, describe) {
  if (pool.length === 1) return pool[0]
  const choice = pool[Math.floor(uniform(api.state, channel + ':' + api.member.charId) * pool.length)]
  if (api.ctx.opts.details) {
    const event = { kind: describe(choice), chance: 1 / pool.length, success: true }
    if (api.entry) (api.entry.checks ??= []).push(event)
    else (store(api).draws ??= []).push(event)
  }
  return choice
}

export function randomTarget(api, label) {
  if (!api.state.rng) return
  const positions = attackPositions(api)
  if (positions.length < 2) return positions[0] ?? 0
  return choose(
    api,
    'target:' + api.member.member.lightcone.id,
    positions,
    (i) => label + ' · цель ' + (i + 1),
  )
}
