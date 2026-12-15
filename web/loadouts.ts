import type { Catalog, Inventory, Member, Profile, Manual } from './domain'
import { affinity } from '../shared/affinitive.js'
import { hero, traceNames, stats, statValue } from './domain.ts'
import { coneLevel, wornCone, traceLevel, inactiveAt, traceCap } from '../shared/progression.js'

export type Variant = { m: Member; label: string; note?: string }
export type UpgradeRange = 'next' | 'all'

export function upgradeVariants(c: Catalog, m: Member, range: UpgradeRange): Variant[] {
  const result: Variant[] = []
  const char = hero(c, m.charId)
  const levels = (current: number, cap: number) =>
    Array.from({ length: Math.min(cap - current, range === 'next' ? 1 : cap) }, (_, i) => current + i + 1)
  const current = m.level ?? 80
  for (const level of levels(current, 80)) {
    result.push({
      label: 'Уровень героя · ' + current + ' → ' + level,
      note: 'Новые малые следы остаются закрытыми.',
      m: { ...m, level, inactiveTraces: inactiveAt(current, m.inactiveTraces) },
    })
  }
  for (const key of Object.keys(m.skillLevels) as (keyof Member['skillLevels'])[]) {
    const from = m.skillLevels[key] ?? traceCap(key)
    for (const to of levels(from, traceCap(key))) {
      result.push({
        label: traceNames[key] + ' · ' + from + ' → ' + to,
        m: { ...m, skillLevels: { ...m.skillLevels, [key]: to } },
      })
    }
  }
  for (const node of m.inactiveTraces ?? []) {
    if (traceLevel(node) > current) continue
    const [stat, value] = char.minor[node - 1]
    result.push({
      label: 'Малый след ' + node + ' · ' + stats[stat] + ' +' + statValue(stat, value),
      m: { ...m, inactiveTraces: m.inactiveTraces?.filter((n) => n !== node) },
    })
  }
  const ex = affinity(m.charId)
  if (ex && !m.affinitive)
    result.push({ label: 'Судьбоносный Эйдолон · EX1', note: ex.detail, m: { ...m, affinitive: true } })
  for (const eidolon of levels(m.eidolon, 6)) {
    const bonuses = Object.entries(char.levelBonuses)
      .filter(([n]) => +n > m.eidolon && +n <= eidolon)
      .flatMap(([, entries]) => Object.entries(entries).map(([key, value]) => traceNames[key] + ' +' + value))
    result.push({
      label: 'Эйдолон · E' + m.eidolon + ' → E' + eidolon,
      note: bonuses.length ? 'Бонусы уровней · ' + bonuses.join(', ') : undefined,
      m: { ...m, eidolon },
    })
  }
  const cone = m.lightcone
  if (cone) {
    const l = c.lightcones.find((item) => item.id === cone.id)!
    if (cone.level && cone.level < 80)
      result.push({
        label: 'Уровень конуса · ' + coneLevel(cone) + ' → 80/80',
        note: l.name + ' · S' + cone.superimposition,
        m: { ...m, lightcone: wornCone(cone, true) },
      })
    if (l.path === char.path)
      for (const superimposition of levels(cone.superimposition, 5)) {
        result.push({
          label: 'Наложение · S' + cone.superimposition + ' → S' + superimposition,
          note: l.name + ' · ' + coneNote(l, m.charId),
          m: { ...m, lightcone: { ...cone, superimposition }, coneSource: undefined },
        })
      }
  }
  return result
}
export type SetMode = 'cavern' | 'planar' | 'split' | 'both'
export type SetOptions = { cavern: string[]; planar: string[] }
export type ConeOptions = {
  source: 'catalog' | 'inventory'
  rank: number
  rarity: number
  borrow?: boolean
  locked?: boolean
  maxLevel?: boolean
}
type Cone = Catalog['lightcones'][number]
type WornCone = NonNullable<Member['lightcone']>
export const coneKey = (l: WornCone) => l.id + ':' + l.superimposition + ':' + coneLevel(l)
type Cavern = Pick<Manual, 'set4' | 'pair'>

export const setChoices = (c: Catalog): SetOptions => ({
  cavern: c.relics.filter((x) => x.kind === 'cavern').map((x) => x.id),
  planar: c.relics.filter((x) => x.kind === 'planar').map((x) => x.id),
})
export function setVariants(
  c: Catalog,
  m: Member,
  mode: SetMode,
  filter: SetOptions = setChoices(c),
): Variant[] {
  const r = m.relics
  if (!r || 'items' in r) return []
  const name = (id: string | null) => c.relics.find((x) => x.id === id)?.name || 'Без комплекта'
  const { pair, set4, set2, ...rest } = r
  const same = (a: Cavern) => a.set4 === set4 && a.pair?.toSorted().join() === pair?.toSorted().join()
  const caves: Cavern[] = []
  if (mode === 'split') {
    filter.cavern.forEach((id, i) => {
      for (const second of filter.cavern.slice(i + 1)) caves.push({ set4: null, pair: [id, second] })
    })
  } else if (mode === 'planar') caves.push({ set4, ...(pair ? { pair } : {}) })
  else for (const id of filter.cavern) caves.push({ set4: id })
  const planars = ['planar', 'both'].includes(mode) ? filter.planar : [set2]
  const variants: Variant[] = []
  for (const cave of caves)
    for (const planar of planars) {
      if (same(cave) && planar === set2) continue
      const label = cave.pair ? cave.pair.map(name).join(' + ') : name(cave.set4)
      variants.push({
        label: mode === 'planar' ? name(planar) : mode === 'both' ? label + ' · ' + name(planar) : label,
        m: { ...m, relics: { ...rest, ...cave, set2: planar } },
      })
    }
  return variants
}
export function coneNote(l: Cone, id: string) {
  if (l.owners.includes(id)) return 'Для этого героя есть отдельная модель пассива.'
  if (l.support === 'partial') return 'Частично · ' + l.note
  if (l.support === 'base') return 'Только базовые характеристики · ' + l.note
  return l.note
}
// Reserve a real copy for each teammate before allowing the selected
// character to borrow anything. Deduplicate equal levels, promotions and ranks.
export function coneVariants(
  c: Catalog,
  p: Profile,
  slot: number,
  opt: ConeOptions,
  owned: Inventory['cones'] = [],
): Variant[] {
  const m = p.team[slot]
  const path = c.characters.find((t) => t.id === m.charId)?.path
  const catalog = c.lightcones.filter((x) => x.path === path && (!opt.rarity || x.rarity === opt.rarity))
  const seen = new Set(m.lightcone ? [coneKey(m.lightcone)] : [])
  const choices: Variant[] = []
  function add(l: Cone, copy: WornCone, source?: Member['coneSource']) {
    const lightcone = wornCone(copy, opt.maxLevel)
    if (seen.has(coneKey(lightcone))) return
    seen.add(coneKey(lightcone))
    choices.push({
      m: { ...m, lightcone, coneSource: source },
      label: l.rarity + '★ ' + l.name + ' · S' + lightcone.superimposition + ' · ' + coneLevel(lightcone),
      note: [source && copyNote(c, source, lightcone), coneNote(l, m.charId)].filter(Boolean).join(' · '),
    })
  }
  if (opt.source === 'catalog') {
    catalog.forEach((l) => add(l, { id: l.id, superimposition: opt.rank }))
    return choices
  }
  const groups = new Map<string, Inventory['cones']>()
  for (const copy of availableCones(p, slot, owned)) {
    const key = coneKey(wornCone(copy, opt.maxLevel))
    const rows = groups.get(key)
    if (rows) rows.push(copy)
    else groups.set(key, [copy])
  }
  for (const group of groups.values()) {
    const lightcone = wornCone(group[0], opt.maxLevel)
    const l = catalog.find((x) => x.id === lightcone.id)
    if (!l || seen.has(coneKey(lightcone))) continue
    const copy = matchingCopy({ ...m, lightcone }, group, opt)
    if (copy) add(l, copy, copy)
  }
  return choices
}

export function canWear(
  copy: Inventory['cones'][number],
  charId: string,
  opt: Pick<ConeOptions, 'borrow' | 'locked'>,
) {
  return (
    copy.owner === charId ||
    ((!copy.locked || !!opt.locked) && (!(copy.owner || copy.ambiguous) || !!opt.borrow))
  )
}
export function sameSource(a: Inventory['cones'][number], b: Inventory['cones'][number]) {
  return (
    a.copyId === b.copyId &&
    a.owner === b.owner &&
    a.locked === b.locked &&
    !!a.ambiguous === !!b.ambiguous &&
    coneKey(a) === coneKey(b)
  )
}
// Return the actual admissible row. Reusing a boolean here can leave stale
// growth or duplicate the previous owner after a second scan.
export function matchingCopy(
  m: Member,
  available: Inventory['cones'],
  opt: Pick<ConeOptions, 'borrow' | 'locked' | 'maxLevel'> = {},
) {
  const wanted = m.lightcone
  if (!wanted) return
  const copies = available.filter(
    (copy) =>
      canWear(copy, m.charId, opt) &&
      (coneKey(copy) === coneKey(wanted) ||
        (opt.maxLevel && coneKey(wornCone(copy, true)) === coneKey(wanted))),
  )
  function priority(copy: Inventory['cones'][number]) {
    if (m.coneSource && sameSource(m.coneSource, copy)) return 0
    if (copy.owner === m.charId) return 1
    if (!copy.locked && !copy.owner && !copy.ambiguous) return 2
    if (!copy.locked) return 3
    return 4
  }
  return copies.sort(
    (a, b) =>
      priority(a) - priority(b) ||
      (b.level ?? 80) - (a.level ?? 80) ||
      (b.ascension ?? 6) - (a.ascension ?? 6) ||
      Number(!!a.ambiguous) - Number(!!b.ambiguous) ||
      (a.owner ?? '').localeCompare(b.owner ?? ''),
  )[0]
}
type Copy = Inventory['cones'][number]
export function copyNote(c: Catalog, copy: Copy, worn: WornCone) {
  const holder = copy.ambiguous
    ? 'владелец не определён'
    : copy.owner
      ? (c.characters.find((h) => h.id === copy.owner)?.name ?? copy.owner)
      : 'свободен'
  const growth = coneKey(copy) === coneKey(worn) ? coneLevel(copy) : coneLevel(copy) + ' → ' + coneLevel(worn)
  return ['В файле S' + copy.superimposition, growth, holder, copy.locked && 'заблокирован']
    .filter(Boolean)
    .join(' · ')
}

export function availableCones(p: Profile, slot: number, owned: Inventory['cones']) {
  const { available } = reserveCones(p, owned, slot)
  // A scanner UID may just be a line number. A new row must not inherit
  // the ID of an item a teammate kept from an older scan.
  const taken = new Set(
    p.team.flatMap((m, i) => (i !== slot && m.coneSource?.copyId ? [m.coneSource.copyId] : [])),
  )
  if (!taken.size) return available
  const ids = new Set([...taken, ...owned.map((l) => l.copyId)])
  let sequence = 0
  return available.map((l) => {
    if (!l.copyId || !taken.has(l.copyId)) return l
    let copyId
    do {
      copyId = 'scan_cone_' + ++sequence
    } while (ids.has(copyId))
    return { ...l, copyId }
  })
}

// A real loadout needs exact growth. A projection can keep its source
// after an upgrade, but never after a downgrade (even at the same level).
export function fitsGrowth(m: Member, copy: Copy) {
  const worn = m.lightcone
  if (!worn || worn.id !== copy.id || worn.superimposition !== copy.superimposition) return false
  if (coneKey(worn) === coneKey(copy)) return true
  const old = m.coneSource
  return (
    !worn.level &&
    !!old?.level &&
    (copy.level ?? 80) >= old.level &&
    (copy.ascension ?? 6) >= (old.ascension ?? 6)
  )
}

function preference(m: Member, copy: Copy, selected?: string) {
  const old = m.coneSource
  const exact = old && sameSource(old, copy)
  const matched =
    old &&
    old.owner === copy.owner &&
    !!old.ambiguous === !!copy.ambiguous &&
    old.locked === copy.locked &&
    ((old.copyId !== undefined && old.copyId === copy.copyId) || coneKey(old) === coneKey(copy))
  const tier =
    copy.owner === m.charId ? 4 : !copy.owner && !copy.ambiguous ? 3 : copy.owner === selected ? 1 : 2
  // Keep copies at the highest level available for an ally who needs it.
  const growth = (copy.level ?? 80) * 7 + (copy.ascension ?? 6)
  return (exact ? 1_000_000 : matched ? 100_000 : 0) + tier * 4000 + (copy.locked ? 0 : 1000) - growth
}

export function reserveCones(p: Profile, owned: Inventory['cones'], slot = -1) {
  const allies = p.team
    .filter((m, i) => i !== slot && m.lightcone)
    .sort((a, b) => a.charId.localeCompare(b.charId))
  // At most four wearers. For each subset keep the best assignment from
  // rows already processed. Descending masks prevent taking a row twice.
  type Match = { valid: number; count: number; score: number; rows: number[] }
  const best: (Match | undefined)[] = Array(1 << allies.length)
  best[0] = { valid: 0, count: 0, score: 0, rows: Array(allies.length).fill(-1) }
  const better = (a: Match, b?: Match) =>
    !b ||
    a.valid > b.valid ||
    (a.valid === b.valid && (a.count > b.count || (a.count === b.count && a.score > b.score)))
  const rows = owned
    .map((copy, j) => ({ copy, j }))
    .sort(
      (a, b) =>
        (a.copy.copyId ?? '').localeCompare(b.copy.copyId ?? '') ||
        (a.copy.owner ?? '').localeCompare(b.copy.owner ?? '') ||
        (a.copy.level ?? 80) - (b.copy.level ?? 80) ||
        (a.copy.ascension ?? 6) - (b.copy.ascension ?? 6),
    )
  for (const { copy, j } of rows) {
    for (let mask = best.length - 2; mask >= 0; mask--) {
      const prev = best[mask]
      if (!prev) continue
      for (let i = 0; i < allies.length; i++) {
        const bit = 1 << i
        if (mask & bit) continue
        const m = allies[i],
          worn = m.lightcone!
        if (worn.id !== copy.id) continue
        const sameRank = worn.superimposition === copy.superimposition
        if (!sameRank && !m.coneSource) continue
        // For manual or stale profiles hold a fallback only after maximizing
        // valid matches. A strict party exchange still rejects those fallbacks.
        const next = {
          valid: prev.valid + Number(fitsGrowth(m, copy)),
          count: prev.count + 1,
          // After a rescan the only physical copy may have gained a
          // superimposition. Reserve its model even if no exact rank
          // remains. This fallback is never a legal party exchange.
          score: prev.score + (sameRank ? 10_000_000 : 0) + preference(m, copy, p.team[slot]?.charId),
          rows: prev.rows.with(i, j),
        }
        if (better(next, best[mask | bit])) best[mask | bit] = next
      }
    }
  }
  let result = best[0]
  for (const match of best) if (match && better(match, result)) result = match
  const claims = new Map<string, Copy>()
  result.rows.forEach((j, i) => {
    if (j >= 0) claims.set(allies[i].charId, owned[j])
  })
  const available = owned.filter((_, j) => !result.rows.includes(j))
  return { available, claims }
}
