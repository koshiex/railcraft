// Companions summoned into a mixed wave have a specific owner. Keep
// reserve indices separate from live positions, including after a refocus.
import { arriveFollowers, eliminate } from './elimination.js'
import { targetAt } from './targets.js'
import { skillInfo } from '../../shared/attacks.js'

export function invite(st, ctx, position, step, spawn) {
  const owner = st.field.slots[position]
  const slots = ctx.escorts[owner]
  if (!slots) return
  const empty = slots.filter((slot) => !st.field.slots.includes(slot))
  const incoming = spawn(st, ctx, position, step, empty)
  if (!incoming?.length) return
  const arrivals = arriveFollowers(st, ctx, incoming)
  const next = st.field.slots.indexOf(owner)
  return {
    incoming,
    arrivals,
    position: next,
    actor: ctx.foes[next].cfg.name,
    skillName: skillInfo(step.id).name,
  }
}

// Delay compaction until all counters to the attack have resolved. A
// naturally defeated servant retains its own death action and kill reward.
export function markDepartures(st, positions) {
  if (positions?.length) st.shared.departures = positions.map((p) => st.field.slots[p])
}
export function departures(st, ctx, batch = []) {
  const { slots } = st.field
  const deadOwners = new Set(batch.map((e) => slots[e.position]))
  const absorbed = st.shared.departures
  delete st.shared.departures
  const gone = []
  for (const [p, f] of ctx.foes.entries()) {
    const owner = f.cfg.escortOf
    if (targetAt(st, p).defeat) continue
    if (owner == null && !absorbed?.includes(slots[p])) continue
    if ((deadOwners.has(owner) && f.cfg.minion !== 'joy') || absorbed?.includes(slots[p])) gone.push(p)
  }
  if (!gone.length) return
  const leaving = gone.map((p) => slots[p])
  if (batch.length) {
    const last = batch.at(-1)
    last.entry.leaving = leaving
    const all = [...batch[0].defeated, ...gone]
    for (const event of batch) event.defeated = all
    return
  }
  const refocused = eliminate(st, ctx, gone)
  return {
    refocused,
    event: {
      av: st.av,
      action: 'arrival',
      charId: null,
      skillName: ctx.summons?.kind === 'arm' ? 'Самоуничтожение манипулятора' : 'Поглощение подкрепления',
      position: 0,
      arrivals: [],
      leaving,
      hits: [],
      damage: 0,
    },
  }
}
