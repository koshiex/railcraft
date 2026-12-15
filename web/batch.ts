import type { Profile, Member, Ranked } from './domain'
import { rankOrder } from '../shared/objective.js'

type Job = {
  profile: Profile
  slot: number
  variants: Member[] | Member[][]
  mode: 'gear' | 'lineup' | 'party'
}

// Keep one server lane available for single simulations on a three-worker host.
// Candidate indices always refer to the original order, regardless of response order.
export async function rankBatches(
  profile: Profile,
  slot: number,
  members: Job['variants'],
  mode: Job['mode'],
  signal: AbortSignal,
  execute: (job: Job) => Promise<Ranked>,
  progress: (n: number) => void,
): Promise<Ranked> {
  const step = Math.min(
    32,
    Math.max(1, Math.floor(1536 / (profile.options.beamWidth * profile.battle.cycles))),
  )
  const merged: Ranked = { baseline: 0, rows: [] }
  let next = 0,
    completed = 0
  async function lane() {
    while (next < members.length) {
      signal.throwIfAborted()
      const from = next
      next += step
      const variants = members.slice(from, next)
      const r = await execute({ profile, slot, variants, mode })
      signal.throwIfAborted()
      if (completed && merged.baseline !== r.baseline)
        throw new Error('Условия расчёта изменились. Повторите подбор.')
      merged.baseline = r.baseline
      for (const row of r.rows) {
        if (row.index === -1 && from) continue
        merged.rows.push({ ...row, index: row.index === -1 ? -1 : from + row.index })
      }
      completed += variants.length
      progress(completed)
    }
  }
  await Promise.all([lane(), lane()])
  merged.rows.sort(rankOrder)
  return merged
}
