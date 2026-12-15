import { ELEMENTS } from './schema.js'
import { retinues } from './retinue.js'
import { automatic, attackInfo, attackStrength, skillInfo } from './attacks.js'
import { enemyStats } from './enemies.js'

// The level and elite multipliers are those of the summoner's stage.
// One slot per simultaneous instance of a species. The identities remain
// stable when formation order changes or the next creature is different.
function minion(minion, id, name, maxHp, toughness, weak, level = 92, spd = 132) {
  const res = Object.fromEntries(ELEMENTS.map((e) => [e, weak.includes(e) ? 0 : 0.2]))
  return { minion, id, name, maxHp, toughness, weak, level, spd, effectRes: 0.3, res, elite: false }
}
const weak = ['Thunder', 'Quantum', 'Imaginary']
export const followers = {
  sting: minion('sting', 8022012, 'Незрелый жаложук', 1735314, 60, ['Quantum', 'Imaginary'], 95, 174.24),
  warrior: minion('warrior', 401201015, 'Воин ярости', 155523, 30, weak),
  blade: minion('blade', 403201002, 'Разъеденное чёрным течением лезвие', 179450, 30, weak),
  axe: minion('axe', 403203002, 'Разъеденный чёрным течением топор', 203376, 40, [
    'Physical',
    'Thunder',
    'Quantum',
  ]),
}

function retinue(foe, body) {
  const def = retinues[foe.attackId]
  if (!def || (foe.level > 100 && foe.level !== 120)) return
  const hall = foe.attackGroup === 'hall'
  // Hall HP scales in thousandths or coarser. Remove stat rounding
  // before reapplying the stage factor to a creature with a different base.
  const scale =
    hall && foe.maxHp
      ? Math.round((1000 * foe.maxHp) / enemyStats(attackInfo(foe.attackId), foe.level, true).maxHp) / 1000 ||
        1
      : 1
  const pool = def.pool.map((id) => {
    const source = attackInfo(id)
    const { name, toughness, weak, res, resist, elite } = source
    const archer = id === 403205002
    const [health, power] = archer ? skillInfo(403303002).params : [1, 1]
    const { spd, maxHp, effectRes } = enemyStats(source, foe.level, hall, scale * health)
    const statusRes = {
      freeze: resist.STAT_CTRL_Frozen,
      entanglement: resist.STAT_Entangle,
      imprisonment: resist.STAT_Confine,
    }
    return {
      id,
      attackId: id,
      ...(hall ? { attackGroup: 'hall' } : {}),
      name,
      level: foe.level,
      minion: def.kind === 'joy' ? 'joy' : def.kind === 'lances' ? 'lance' : 'follower',
      spd,
      // Passive targets have no action gauge in the data. A positive
      // divisor is required by generic break-delay calculations.
      ...(def.reactive ? { reactive: true, spd: spd || 1 } : {}),
      ...(archer
        ? {
            scriptAttack:
              Math.round(
                1e8 *
                  power *
                  attackStrength({ attackId: id, level: foe.level, attackGroup: foe.attackGroup }),
              ) / 1e8,
            reactive: true,
          }
        : {}),
      ...(id === 4012010 ? { protection: 'warrior' } : {}),
      maxHp: def.kind === 'choir' ? foe.maxHp : maxHp,
      toughness,
      weak,
      ...(def.kind === 'choir' ? { sharedWith: body } : {}),
      ...(def.kind === 'joy' ? { fraction: skillInfo(id * 100 + 5).params[id === 5023011 ? 0 : 3] } : {}),
      res: Object.fromEntries(ELEMENTS.map((e) => [e, res[e] ?? 0])),
      effectRes,
      elite,
      controlRes: resist.STAT_CTRL ?? 0,
      statusRes,
      ...(resist.STAT_DOT_Burn === 1 ? { burnImmune: true } : {}),
    }
  })
  return { body, kind: def.kind, pool, groups: {}, def }
}
// Reserve additional stable report slots after any existing boss party.
// escortOf references the summoner's public slot and survives compaction.
export function escortPool(enemy, foes) {
  if (!automatic(enemy) || !enemy.defeatAll) return []
  return foes.flatMap((foe, body) => {
    const mode = body < enemy.count ? enemy.mode : enemy.nextWave?.mode
    const def = retinues[foe.attackId]
    if (mode !== 'normal' || !def?.escort) return []
    return retinue(foe, body)?.pool.map((add) => ({ ...add, escortOf: body })) ?? []
  })
}
export function summonPlan(enemy) {
  const wave = enemy.nextWave
  if (!enemy.defeatAll || (wave ?? enemy).mode !== 'normal' || (wave ? wave.foes.length : enemy.count) !== 1)
    return
  const foe = wave ? wave.foes[0] : enemy
  if (foe.nextPhase || foe.gluttony) return
  const body = wave ? enemy.count : 0
  if (!foe.behavior && automatic(enemy) && !retinues[foe.attackId]?.escort) return retinue(foe, body)
  if (!['swarm', 'zandar'].includes(foe.behavior)) return
  const pool = []
  const groups = {}
  const counts = foe.behavior === 'swarm' ? { sting: 4 } : { warrior: 4, blade: 4, axe: 1 }
  for (const [kind, n] of Object.entries(counts)) {
    const base = followers[kind]
    const cfg =
      kind !== 'sting' && automatic(enemy) ? { ...base, attackId: base.id, attackGroup: 'hall' } : base
    groups[kind] = Array.from({ length: n }, () => body + pool.push(cfg))
  }
  return { body, kind: foe.behavior, pool, groups }
}
