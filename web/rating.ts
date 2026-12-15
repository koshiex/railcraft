import { z } from 'zod'
import { substitute, validateProfile } from '../shared/schema.js'
import type { Row, Member, Catalog, Profile } from './domain'

export function ratingRows(
  rows: (Row & { index: number })[],
  choices: { m: Member; label: string; team?: Member[] }[],
  focus: Member,
) {
  return rows.map((row) => {
    const pick = choices[row.index]
    if (!pick) return { ...row, label: 'Исходная сборка', m: focus }
    return pick.team ? { ...row, label: pick.label, team: pick.team } : { ...row, ...pick }
  })
}
// Validate the index on load. Parse only the selected team in full when
// the user opens it. No stored damage, AV or position is an input to combat.
const fileSchema = z.object({
  mode: z.enum(['main', 'sets', 'scan', 'party', 'lineup', 'upgrades', 'cones', 'farm', 'speed']),
  slot: z.number().int().min(0).max(3),
  model: z.string().max(80).optional(),
  profile: z.unknown(),
  rows: z
    .array(
      z.object({
        index: z.number().int().min(-1).max(1023),
        label: z.string().max(1000),
        total: z.number().finite().nonnegative(),
        dreamWipe: z.number().nonnegative().optional(),
        firstLethal: z
          .object({ charId: z.string().regex(/^\d{4}$/), av: z.number().nonnegative() })
          .optional(),
        reachedAt: z.number().nonnegative().nullish(),
        spentCycles: z.number().int().min(0).max(10).nullish(),
        team: z.unknown().optional(),
        m: z.unknown().optional(),
      }),
    )
    .min(2)
    .max(1025),
})
export function openRating(raw: unknown, c: Catalog) {
  const data = fileSchema.safeParse(raw)
  if (!data.success) throw new Error('Повреждён файл рейтинга Railcraft.')
  const { rows, profile, slot } = data.data
  const base: Profile = validateProfile(profile, c)
  if (
    !base.team[slot] ||
    new Set(rows.map((r) => r.index)).size !== rows.length ||
    rows.some((r) => r.index >= rows.length - 1)
  )
    throw new Error('Проверьте выбранного героя и номера строк рейтинга.')
  return { ...data.data, profile: base }
}
export type SavedRating = ReturnType<typeof openRating>
export function chosenProfile(file: SavedRating, index: number, c: Catalog): Profile {
  const row = file.rows[index]
  if (!row) throw new Error('Строка рейтинга не найдена.')
  const { profile, mode, slot } = file
  if (row.index === -1) return profile
  const next = mode === 'party' ? { ...profile, team: row.team } : substitute(profile, slot, row.m)
  return validateProfile(next, c)
}
