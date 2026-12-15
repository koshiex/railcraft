import { encounter, hasScriptedAttacks } from './formation.js'

export function attackMode(enemy) {
  if (enemy.incoming) return enemy.incoming.target
  if (enemy.attacks) return enemy.attacks
  return hasScriptedAttacks(enemy) ? 'legacy' : 'off'
}

// Old exports carry neither an attack switch nor a per-enemy ID. Resolve
// those only on edit. A deliberately cleared ID in a new profile stays clear.
export function setAttackMode(enemy, catalog, mode) {
  const updated = structuredClone(enemy)
  if (!enemy.attacks) {
    const positions = catalog.stages.flatMap((w) => w.positions.map((p) => p.foe))
    for (const foe of encounter(updated)) {
      if (
        foe.attackId ||
        foe.scriptAttack ||
        foe.behavior === 'swarm' ||
        foe.behavior === 'sam' ||
        foe.nextPhase === 'legion'
      )
        continue
      const hall = positions.find(
        (f) => foe.name === f.name && foe.level === f.level && foe.maxHp === f.maxHp,
      )
      const target = hall ?? catalog.enemies.find((e) => e.name === foe.name)
      if (!target?.attackId) continue
      foe.attackId = target.attackId
      if (hall) {
        foe.attackGroup = 'hall'
        // An old Hall export may omit a turn at entry. Only fill this
        // on activation, and preserve custom speed and delay values.
        if (foe.spd === hall.spd && foe.initialAVRatio == null && hall.initialAVRatio === 0)
          foe.initialAVRatio = 0
      }
    }
  }
  delete updated.incoming
  updated.attacks = mode
  return updated
}
export function attackSummary(enemy) {
  if (enemy.mode === 'broken' && (!enemy.nextWave || enemy.nextWave.mode === 'broken'))
    return 'Нет атак · стойкость пробита'
  if (enemy.incoming) return 'Контрольный удар'
  if (enemy.attacks === 'off') return 'Без атак'
  if (!enemy.attacks) return hasScriptedAttacks(enemy) ? 'Прежний сценарий босса' : 'Без атак'
  if (!hasScriptedAttacks(enemy)) return 'Нет сценария атак'
  return 'Атаки по сценарию'
}
