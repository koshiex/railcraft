import type { Character } from './domain'

export const roles = { damage: 'Урон', support: 'Поддержка', sustain: 'Выживание' }
export type Role = keyof typeof roles

// Primary role for discovery and candidate ordering only. A character can
// perform other roles and the combat simulation is the judge of a lineup.
const support = new Set([
  '1006',
  '1106',
  '1218',
  '1225',
  '1321',
  '1406',
  '1415',
  '1502',
  '1508',
  '1511',
  '8007',
  '8008',
  '8009',
  '8010',
])
const sustain = new Set(['1409', '1503', '1512'])

export function roleOf({ id, path }: Pick<Character, 'id' | 'path'>): Role {
  if (path === 'Knight' || path === 'Priest' || sustain.has(id)) return 'sustain'
  if (path === 'Shaman' || support.has(id)) return 'support'
  return 'damage'
}
