import { MAINS, SUB_STATS, subValue } from '../shared/inventory.js'
import { compareOutcomes, rankingScore } from '../shared/objective.js'
import {
  hero,
  setName,
  slots,
  stats,
  statValue,
  type Catalog,
  type Member,
  type Piece,
  type Profile,
} from './domain.ts'
import type { Variant } from './loadouts.ts'

type Slot = Piece['slot']
export type Farm = Catalog['farms'][number]
export type FarmVariant = Variant & { farm: Farm; setId: string; slot?: Slot }

export const patterns = {
  crit: ['critDmg', 'critRate', 'spd', 'atkPct', 'atk'],
  break: ['breakEffect', 'spd', 'atkPct', 'effectHitRate', 'hpPct'],
  dot: ['atkPct', 'spd', 'effectHitRate', 'atk', 'breakEffect'],
  support: ['spd', 'effectRes', 'hpPct', 'defPct', 'breakEffect'],
  hp: ['critDmg', 'critRate', 'hpPct', 'spd', 'hp'],
  def: ['defPct', 'critDmg', 'critRate', 'spd', 'def'],
}
// Including the first value of each line. A fifth property in the priority
// list replaces the line which would duplicate the main property.
// https://www.prydwen.gg/star-rail/guides/relics/
export const distributions = ['2222', '3221', '4211', '5111', '3222', '4321', '5211', '6111'] as const
export type FarmOptions = {
  mode: 'set' | 'piece'
  kind: 'all' | Farm['kind']
  source: string
  slot: Slot | ''
  main: string
  priority: string[]
  distribution: (typeof distributions)[number]
}
export function farmDefaults(c: Catalog, m: Member): FarmOptions {
  const { path } = hero(c, m.charId)
  const r = m.relics
  const individual = r && 'items' in r
  const main = individual ? r.items.find((item) => item.slot === 'rope')?.main : r?.mainStats.rope
  const priority =
    main === 'breakEffect'
      ? patterns.break
      : path === 'Knight'
        ? patterns.def
        : path === 'Priest' || path === 'Shaman'
          ? patterns.support
          : main === 'hpPct'
            ? patterns.hp
            : patterns.crit
  return {
    mode: individual ? 'piece' : 'set',
    kind: 'all',
    source: '',
    slot: '',
    main: '',
    priority: [...priority],
    distribution: '3221',
  }
}
export function slotKind(slot: Slot) {
  return slot === 'sphere' || slot === 'rope' ? 'planar' : 'cavern'
}

export function projectedStats(main: string, options: FarmOptions) {
  const keys = options.priority.filter((k) => k !== main).slice(0, 4)
  return Object.fromEntries(
    keys.map((key, i) => {
      const n = Number(options.distribution[i])
      return [key, subValue(key, n, n)]
    }),
  )
}
function asProjection(item: Piece, id: string, setId: string, used: Set<string>): Piece {
  const prefix = 'sim-' + id + '-' + item.slot + '-' + setId
  let key = prefix
  for (let n = 2; used.has(key); n++) key = prefix + '-' + n
  return { ...item, id: key, setId, owner: null, locked: false }
}

function projectSet(m: Member, kind: Farm['kind'], setId: string, used: Set<string>): Member | undefined {
  const r = m.relics!
  if ('items' in r) {
    const items = r.items.map((item) =>
      slotKind(item.slot) === kind && item.setId !== setId ? asProjection(item, m.charId, setId, used) : item,
    )
    if (items.every((x, i) => x === r.items[i])) return
    return { ...m, relics: { items } }
  }
  if (kind === 'planar') return r.set2 === setId ? undefined : { ...m, relics: { ...r, set2: setId } }
  const { pair, ...rest } = r
  if (!pair && r.set4 === setId) return
  return { ...m, relics: { ...rest, set4: setId } }
}

export function farmVariants(c: Catalog, p: Profile, slot: number, options: FarmOptions): FarmVariant[] {
  const m = p.team[slot]
  const r = m.relics
  if (!r || (options.mode === 'piece' && !('items' in r))) return []
  if (
    options.mode === 'piece' &&
    (options.priority.length !== 5 ||
      new Set(options.priority).size !== 5 ||
      options.priority.some((k) => !SUB_STATS.includes(k)) ||
      !distributions.includes(options.distribution))
  )
    return []
  const rows: FarmVariant[] = []
  const used = new Set(
    p.team.flatMap((t) => (t.relics && 'items' in t.relics ? t.relics.items.map((x) => x.id) : [])),
  )
  for (const farm of c.farms) {
    if (options.kind !== 'all' && options.kind !== farm.kind) continue
    if (options.source && options.source !== farm.id) continue
    for (const setId of farm.sets) {
      const name = setName(c, setId)
      if (options.mode === 'set') {
        const next = projectSet(m, farm.kind, setId, used)
        if (next)
          rows.push({
            m: next,
            label: farm.name + ' · ' + name,
            note: farm.kind === 'planar' ? 'Пара украшений' : 'Четыре предмета',
            farm,
            setId,
          })
        continue
      }
      if (!('items' in r)) continue
      for (const old of r.items) {
        if (slotKind(old.slot) !== farm.kind || (options.slot && old.slot !== options.slot)) continue
        const main = options.slot && options.main ? options.main : old.main
        if (!MAINS[old.slot].includes(main)) continue
        const subStats = projectedStats(main, options)
        if (
          old.setId === setId &&
          old.main === main &&
          old.level === 15 &&
          Object.entries(subStats).every(([k, v]) => old.subStats[k] === v)
        )
          continue
        const piece = asProjection({ ...old, level: 15, main, subStats }, m.charId, setId, used)
        const items = r.items.map((item) => (item === old ? piece : item))
        const gains = Object.entries(subStats).map(([k, v]) => stats[k] + ' ' + statValue(k, v))
        rows.push({
          m: { ...m, relics: { items } },
          label: farm.name + ' · ' + slots[old.slot] + ' · ' + name,
          note: stats[main] + ' · ' + gains.join(' · '),
          farm,
          setId,
          slot: old.slot,
        })
      }
    }
  }
  return rows
}

// Rows are already sorted by the selected objective and filtered by stats.
// Never sum gains across independent projections.
export function leadingSources(
  rows: { index: number; total: number; reachedAt?: number | null; spentCycles?: number | null }[],
) {
  const first = rows.find((row) => row.index !== -1)
  if (!first) return { count: 0, improves: false }
  const versus = (other: typeof first) =>
    compareOutcomes(
      first.reachedAt,
      other.reachedAt,
      rankingScore(first),
      rankingScore(other),
      first.spentCycles,
      other.spentCycles,
    )
  return {
    count: rows.filter((row) => row.index !== -1 && !versus(row)).length,
    improves: rows.some((row) => row.index === -1 && versus(row) < 0),
  }
}

export function bestBySource<T extends { index: number }>(variants: FarmVariant[], rows: T[]) {
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (row.index === -1) return true
    const id = variants[row.index].farm.id
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}
