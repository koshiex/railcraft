import data from './enemy-skills.json' with { type: 'json' }
import { plans, stepsOf } from './enemy-plans.js'

export const knownAttack = (id) => Object.hasOwn(plans, id)
export const attackInfo = (id) => data.units[id]
export const skillInfo = (id) => data.skills[id]
export const bossSkill = (code, slot) => data.triggers[code][slot]

// Only HardLevelGroup 3 has an actual level-120 row. For the ordinary
// reference sheet use 1.4x level 100 (Reaver ~1082 ATK) as an estimate.
// Intermediate custom levels interpolate within their own group.
export function attackStrength(foe) {
  if (foe.scriptAttack != null) return foe.scriptAttack
  const hall = foe.attackGroup === 'hall'
  const level = Math.min(100, foe.level)
  const initial = hall && level > 80 ? data.hallAfter80[level - 81] : data.normal[level - 1]
  const end = hall ? data.hallAfter80.at(-1) : data.normal.at(-1) * 1.4
  const ratio = foe.level <= 100 ? initial : initial + (end - initial) * ((foe.level - 100) / 20)
  const base = attackInfo(foe.attackId)?.base ?? 18
  return Math.round(base * ratio * 1e8) / 1e8
}

export function energyOf(step) {
  return step.target === 'prepare' || step.target === 'aim' ? 0 : (step.energy ?? skillInfo(step.id).energy)
}
export function attackPreview(id) {
  const plan = plans[id]
  if (!plan) return null
  const moves = stepsOf(plan).map((step) => ({
    id: step.id,
    name: skillInfo(step.id).name,
    target: step.target ?? 'aggro',
    energy: energyOf(step),
    adjacent: step.adjacentEnergy,
    bounces: step.bounces,
    variable: !!step.perCharge,
    bonus: step.bonus,
    split: !!step.split,
  }))
  const distinct = new Map(moves.map((m) => [JSON.stringify(m), m]))
  return { note: plan.note, moves: [...distinct.values()] }
}
export function effectHitRate(level, attackGroup) {
  if (level > 100 && attackGroup === 'hall') return 0.4 + (level - 100) / 200
  return Math.max(0, level - 50) / 125
}

export function automatic(enemy) {
  return enemy.attacks === 'auto' && !enemy.incoming
}

export function hasPlannedAttacks(enemy) {
  if (!automatic(enemy)) return false
  const first =
    enemy.mode !== 'broken' &&
    (knownAttack(enemy.attackId) || enemy.sides?.some((s) => s && knownAttack(s.attackId)))
  const next = enemy.nextWave
  return !!(first || (next && next.mode !== 'broken' && next.foes.some((s) => knownAttack(s.attackId))))
}
