import { mainValue, relicBonuses } from '../shared/inventory.js'
import type { Piece } from './domain.ts'

export const metrics = ['speed', 'critRate', 'breakEffect', 'effectHitRate', 'hp'] as const
export type Metric = (typeof metrics)[number]
export type Values = Record<Metric, number>
export type Goals = Partial<Values>
export type Bag = Record<string, number>
export type Seed = { values: Values; hp: number; spd: number; overrides: Bag }
export type SetModifiers = Record<string, { 2: Bag; 4: Bag }>
export type Bases = { seeds: Seed[]; sets: SetModifiers }
export const epsilon = 1e-9

export function meets(row: Values & { precise?: Values }, minimum: Goals, maximum: Goals = {}) {
  const values = row.precise ?? row
  return metrics.every(
    (key) =>
      (minimum[key] === undefined || values[key] + epsilon >= minimum[key]) &&
      (maximum[key] === undefined || values[key] - epsilon <= maximum[key]),
  )
}
export function itemStats(piece: Piece): Bag {
  return { ...piece.subStats, [piece.main]: mainValue(piece.main, piece.level) }
}
export function added(seed: Seed, bag: Bag, k: Metric) {
  const stat = k === 'speed' ? 'spd' : k
  if (seed.overrides[stat] !== undefined) return 0
  return (
    (bag[stat] ?? 0) +
    (k === 'speed' ? seed.spd * (bag.spdPct ?? 0) : k === 'hp' ? seed.hp * (bag.hpPct ?? 0) : 0)
  )
}
export function projectSheet(seed: Seed, sets: SetModifiers, items: Piece[]) {
  const values = { ...seed.values }
  const apply = (bag: Bag) => {
    for (const k of metrics) values[k] += added(seed, bag, k)
  }
  for (const item of items) apply(itemStats(item))
  for (const { id, pieces } of relicBonuses({ items })) apply(sets[id][pieces === 4 ? 4 : 2])
  return values
}
