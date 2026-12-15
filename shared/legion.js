import { escortPool, summonPlan } from './summons.js'
import { encounter } from './formation.js'
import { ELEMENTS } from './schema.js'

// MoC 1037, stage 30127122. The carrier (4014020) and the combat
// body (4014012) have a single shared bar. Only the latter is targetable.
// Reserve seats for 4012060, never a second instance of the main bar.
export const transferRatio = 0.135
const weak = ['Thunder', 'Quantum', 'Imaginary']
const res = Object.fromEntries(ELEMENTS.map((k) => [k, weak.includes(k) ? 0 : 0.2]))
export function legionCopy(owner, phase = 1) {
  return {
    name: 'Копия · место ' + (owner + 1),
    copyOf: owner,
    level: 95,
    spd: 132,
    toughness: 80,
    maxHp: phase === 2 ? 1627774 : 1356478,
    weak,
    res,
    effectRes: 0.4,
    controlRes: 1,
    elite: false,
  }
}
export function legionPlan(enemy, size) {
  if (!enemy.defeatAll) return
  const { nextWave: wave } = enemy
  const first = wave ? wave.foes[0] : enemy
  if (!first.copies || first.nextPhase !== 'legion' || (wave ? wave.foes.length : enemy.count) !== 1) return
  const body = wave ? enemy.count : 0
  // The full line is [3,1,0,2,4]. Assume a reflected ally line.
  const owners = [[], [0], [1, 0], [1, 0, 2], [2, 1, 3, 0]][size]
  return { body, owners, slots: owners.map((_, j) => body + j + 1) }
}
export function reportFoes(profile) {
  const foes = encounter(profile.enemy)
  const plan = legionPlan(profile.enemy, profile.team.length)
  const adds = plan ? plan.owners.map((i) => legionCopy(i)) : (summonPlan(profile.enemy)?.pool ?? [])
  return foes.concat(adds, escortPool(profile.enemy, foes))
}
