import {
  fromInventory,
  hero,
  type Catalog,
  type Inventory,
  type Preset,
  type Stored,
  type Member,
  type Profile,
} from './domain.ts'
import { identity } from '../shared/schema.js'
import type { Candidate } from './floor'
type Resolved = { candidate: Candidate; reason?: never } | { candidate?: never; reason: string }

export function scanTeams(c: Catalog, file: Inventory) {
  const ready = new Map<string, Member>()
  const incomplete = new Map<string, number>()
  for (const row of file.characters) {
    const m = fromInventory(file, c, hero(c, row.charId).member)
    const count = m.relics && 'items' in m.relics ? m.relics.items.length : 0
    if (count === 6) ready.set(row.charId, m)
    else incomplete.set(row.charId, count)
  }
  const missing = [...incomplete].map(([id, n]) => hero(c, id).name + ' · ' + n + '/6')
  const available = Array.from(ready.values()).sort((a, b) =>
    hero(c, a.charId).name.localeCompare(hero(c, b.charId).name, 'ru'),
  )
  // Equipment belongs to a particular Path. Only Caelus/Stelle on
  // the same Path can substitute for one another in a template.
  function resolve(row: Candidate): Resolved {
    const team: Member[] = []
    const aliases = new Map<string, string>()
    const errors = []
    for (const src of row.team) {
      const id = src.charId
      const entry = hero(c, id)
      const assigned =
        ready.get(id) ??
        (identity(id) === 'trailblazer'
          ? available.find(
              (m) => identity(m.charId) === 'trailblazer' && hero(c, m.charId).path === entry.path,
            )
          : undefined)
      if (!assigned) {
        errors.push(entry.name + ' · ' + (incomplete.has(id) ? incomplete.get(id) + '/6' : 'нет в файле'))
        continue
      }
      aliases.set(id, assigned.charId)
      team.push({ ...assigned, policy: { ...src.policy } })
    }
    if (errors.length) return { reason: errors.join(', ') }
    for (const m of team)
      if (m.policy.buffTarget) m.policy.buffTarget = aliases.get(m.policy.buffTarget) ?? null
    return { candidate: { ...row, team } }
  }
  return { available, missing, resolve }
}

export function floorCandidates(
  c: Catalog,
  presets: Preset[],
  saved: Stored[],
  p: Profile,
  file?: Inventory,
  examples = true,
) {
  const roster = file ? scanTeams(c, file) : undefined
  const list: Candidate[] = []
  const excluded: { name: string; reason: string }[] = []
  const seen = new Set<string>()
  let duplicates = 0
  function add(key: string, name: string, team: Member[]) {
    const entry = { key, name, team }
    const bound = roster ? roster.resolve(entry) : { candidate: entry }
    if (!bound.candidate) {
      excluded.push({ name, reason: bound.reason })
      return
    }
    const contents = JSON.stringify(bound.candidate.team)
    if (seen.has(contents)) {
      duplicates++
      return
    }
    seen.add(contents)
    list.push(bound.candidate)
  }
  add('current', 'Текущий отряд', p.team)
  for (const [i, { name, profile }] of saved.entries()) add('saved' + i, name, profile.team)
  if (examples)
    for (const [i, { name, profile, training }] of presets.entries())
      if (!training) add('preset' + i, name, profile.team)
  return { list, excluded, duplicates, roster }
}
