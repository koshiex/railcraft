import { lineup } from './formation.js'
import { foeSchema } from './schema.js'

export function focusOf(stage) {
  return stage.positions.length === 3 ? 1 : 0
}
function order(stage, focus) {
  const n = stage.positions.length
  if (n === 3 && focus !== 1) throw new Error('В тройке основная цель в центре.')
  if (!Number.isInteger(focus) || focus < 0 || focus >= n) throw new Error('Неизвестная позиция волны.')
  return focus === 1 ? (n === 3 ? [1, 0, 2] : [1, 0]) : n === 2 ? [0, 1] : [0]
}
export function withWave(profile, stage, focus = focusOf(stage), echo = true, defeatAll = false) {
  const [main, ...sides] = order(stage, focus).map((i) => structuredClone(stage.positions[i].foe))
  const enemy = {
    ...main,
    attacks: profile.enemy?.attacks === 'off' ? 'off' : 'auto',
    count: 1 + sides.length,
    ...(sides.length ? { sides } : {}),
    ...(echo ? { turbulence: 'echo' } : {}),
    ...(defeatAll ? { defeatAll: true } : {}),
    mode: stage.mode,
    extraVuln: 0,
    extraResShred: 0,
    extraDefShred: 0,
  }
  const battle = { ...profile.battle }
  delete battle.targetDamage
  return { ...profile, battle, enemy }
}

/** @param {{ focus?: number, nextFocus?: number, echo?: boolean }} [options] */
export function withNode(profile, stages, key, options = {}) {
  const { focus, nextFocus, echo = true } = options
  const first = stages.find((w) => w.key === key + '.1')
  const second = stages.find((w) => w.key === key + '.2')
  if (!first || !second) throw new Error('Неизвестный узел Зала.')
  const copy = withWave(profile, first, focus, echo, true)
  copy.enemy.nextWave = {
    mode: second.mode,
    foes: order(second, nextFocus ?? focusOf(second)).map((i) => structuredClone(second.positions[i].foe)),
  }
  return copy
}

// Recognise unedited formations even after exporting/importing a profile.
// Never retain a stage label on manually edited enemy statistics.
const fields = Object.keys(foeSchema.shape)
function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  )
}
export function waveMatch(stages, enemy) {
  if (enemy.reinforcements || !enemy.maxHp) return
  const foes = lineup(enemy)
  for (const stage of stages) {
    if (enemy.nextWave && !stage.key.endsWith('.1')) continue
    if (stage.level !== enemy.level || stage.mode !== enemy.mode || stage.positions.length !== enemy.count)
      continue
    for (const focus of enemy.count === 2 ? [0, 1] : [focusOf(stage)]) {
      if (stage.positions[focus].foe.maxHp !== enemy.maxHp) continue
      if (
        order(stage, focus).every((slot, i) =>
          fields.every((k) => same(foes[i][k], stage.positions[slot].foe[k])),
        )
      ) {
        if (!enemy.nextWave) return { stage, focus }
        const next = stages.find((w) => w.key === stage.key.slice(0, -1) + '2')
        const wave = enemy.nextWave
        if (!next || next.mode !== wave.mode || wave.foes.length !== next.positions.length) continue
        for (const nextFocus of wave.foes.length === 2 ? [0, 1] : [focusOf(next)])
          if (
            order(next, nextFocus).every((slot, i) =>
              fields.every((k) => same(wave.foes[i][k], next.positions[slot].foe[k])),
            )
          )
            return { stage, focus, next, nextFocus }
      }
    }
  }
}
