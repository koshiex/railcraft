import { hasPlannedAttacks } from './attacks.js'
import { escortPool, summonPlan } from './summons.js'
import { foeSchema } from './schema.js'

// Keep combat-wide settings out of the independently editable opponent.
// Drafts can contain an empty name while the user is typing.
const keys = Object.keys(foeSchema.shape)
/** @returns {import('zod').infer<typeof foeSchema>} */
export function enemyCopy(enemy) {
  return Object.fromEntries(keys.map((key) => [key, structuredClone(enemy[key])]))
}
export function opponent(enemy, index) {
  return enemy.sides?.[index - 1] ?? enemy
}
export function lineup(enemy) {
  return Array.from({ length: enemy.count }, (_, i) => opponent(enemy, i))
}
// The first formation is editable separately. Event IDs stay stable across
// both waves, independent of which enemies are still in combat.
export function encounter(enemy) {
  return lineup(enemy).concat(enemy.nextWave?.foes ?? [])
}
// Manual incoming hits override targeting, but the user can switch back to
// scripted attacks while editing either wave.
export function hasSamAttacks(enemy) {
  if (enemy.attacks === 'off') return false
  const active = (mode, count, foe) =>
    mode === 'normal' && count === 1 && foe.behavior === 'sam' && !!foe.scriptAttack
  const wave = enemy.nextWave
  return (
    active(enemy.mode, enemy.count, enemy) || !!(wave && active(wave.mode, wave.foes.length, wave.foes[0]))
  )
}
export function hasSwarmAttacks(enemy) {
  if (enemy.attacks === 'off') return false
  const boss = enemy.nextWave?.foes[0] ?? enemy
  const fixed = enemy.attacks === 'auto' && !enemy.defeatAll && enemy.count === 1 && enemy.mode !== 'broken'
  return !!boss.scriptAttack && boss.behavior === 'swarm' && (fixed || summonPlan(enemy)?.kind === 'swarm')
}
export function hasLegionAttacks(enemy) {
  if (enemy.attacks === 'off') return false
  const wave = enemy.nextWave
  const body = wave?.foes[0] ?? enemy
  return (
    (!!enemy.defeatAll || enemy.attacks === 'auto') &&
    (wave ? wave.foes.length : enemy.count) === 1 &&
    (wave?.mode ?? enemy.mode) === 'normal' &&
    body.nextPhase === 'legion' &&
    !body.behavior &&
    !!body.scriptAttack
  )
}
export function hasScriptedAttacks(enemy) {
  return hasSamAttacks(enemy) || hasSwarmAttacks(enemy) || hasLegionAttacks(enemy) || hasPlannedAttacks(enemy)
}
export function resizeFormation(enemy, count) {
  const sides = Array.from({ length: count - 1 }, (_, i) => enemy.sides?.[i] ?? null)
  const updated = { ...enemy, count }
  if (sides.some(Boolean)) updated.sides = sides
  else delete updated.sides
  return updated
}
export function changeEnemy(enemy, index, foe) {
  if (!index) return { ...enemy, ...enemyCopy(foe) }
  const sides = Array.from({ length: enemy.count - 1 }, (_, i) =>
    i === index - 1 ? foe && enemyCopy(foe) : (enemy.sides?.[i] ?? null),
  )
  return resizeFormation({ ...enemy, sides }, enemy.count)
}
// StageMonsterInvasionParam, level II. This is a separate bar on the same target.
export function invasionHP(foe, hp = foe.maxHp) {
  return foe.gluttony && hp ? (hp * (foe.nextPhase ? 72 : 40)) / 100 : 0
}
export function totalHP(enemy, assumed) {
  let hp = 0
  for (const foe of encounter(enemy)) {
    const n = foe === enemy ? (assumed ?? foe.maxHp) : foe.maxHp
    if (!n) return
    hp += n * (enemy.defeatAll && foe.nextPhase ? 2 : 1)
    if (enemy.defeatAll) hp += invasionHP(foe, n)
  }
  // Before the attacks have been resolved show the full possible tree.
  if (enemy.defeatAll)
    for (const form of escortPool(enemy, encounter(enemy))) {
      if (form.minion === 'joy') hp += form.fraction * form.maxHp
    }
  return hp
}
