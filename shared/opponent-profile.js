// A reference opponent uses the level table, not the HP multiplier of
// any particular stage. Importing a Hall wave keeps its own exact numbers.
import { attackInfo, knownAttack } from './attacks.js'
import { enemyStats } from './enemies.js'
import { ELEMENTS, foeSchema } from './schema.js'

const protection = {
  2005010: 'shell',
  3013010: 'shell',
  800304016: 'shade',
  4013010: 'praetor',
  4034010: 'embers',
  4014012: 'titan',
}
const phase = { 3014020: 'dream', 4034010: 'embers', 4014020: 'legion' }

// These effects belong to the monster itself. Stage buffs and ownership
// of another unit (e.g. a summoned archer) do not belong to its template.
export function traits(id, encounter = id) {
  return {
    ...(id === 4044010 ? { behavior: 'zandar' } : {}),
    ...(id === 3002020 ? { prize: 'fortune' } : {}),
    ...(id === 3025010 ? { bars: 3 } : {}),
    ...(protection[id] ? { protection: protection[id] } : {}),
    ...(phase[encounter] ? { nextPhase: phase[encounter] } : {}),
  }
}

export function specificResistances(d) {
  const status = Object.fromEntries(
    Object.entries({
      freeze: d.STAT_CTRL_Frozen,
      entanglement: d.STAT_Entangle,
      imprisonment: d.STAT_Confine,
    }).filter(([, v]) => v != null),
  )
  return {
    ...(d.STAT_DOT_Burn === 1 ? { burnImmune: true } : {}),
    ...(d.STAT_CTRL ? { controlRes: d.STAT_CTRL } : {}),
    ...(Object.keys(status).length ? { statusRes: status } : {}),
  }
}

/**
 * @param {{level:number,attackId?:number,attackGroup?:'hall'}} options
 * @returns {import('zod').infer<typeof foeSchema>|null}
 */
export function opponentProfile({ attackId, level, attackGroup }) {
  if (!knownAttack(attackId)) return null
  const s = attackInfo(attackId)
  const hall = attackGroup === 'hall'
  const stats = enemyStats(s, level, hall)
  if (!stats) return null
  return foeSchema.parse({
    name: s.name,
    level,
    attackId,
    ...(hall && { attackGroup }),
    ...stats,
    elite: s.elite,
    ...(s.boss ? { boss: true } : {}),
    toughness: s.toughness,
    weak: s.weak,
    ...(s.initialAVRatio != null ? { initialAVRatio: s.initialAVRatio } : {}),
    res: Object.fromEntries(ELEMENTS.map((k) => [k, s.res[k] ?? 0])),
    controlRes: 0,
    ...specificResistances(s.resist),
    ...traits(attackId),
  })
}
