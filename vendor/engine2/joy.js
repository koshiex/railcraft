// Monster_XP_Elite02_03_Ability. The children are required enemies. Each
// family counts as one encounter objective, but each kill gives its own
// rewards, independent of which member is promoted to the focus.
import { skillInfo } from '../../shared/attacks.js'
import { formation, targetAt, extraState, delay } from './targets.js'
import { frozenAt } from './equipment.js'
import { distribution, forcedTarget, draw } from './aggro.js'
import { roll } from './random.js'
import { markApplied } from './enemy-effects.js'
import { gainJoke } from './overrides/_elation.js'
import { seats, statusOf, idOf } from './recipients.js'

export const joyForm = (id) => id >= 5023010 && id <= 5023012
const group = (ctx, slot) => ctx.allFoes[slot].cfg.escortOf ?? slot

function children(ctx, slot) {
  const root = group(ctx, slot)
  const reserve = ctx.escorts?.[root]
  if (!reserve) return []
  if (slot === root) return reserve.slice(0, 2)
  if (ctx.allFoes[slot].cfg.attackId === 5023012) return []
  const offset = (reserve.indexOf(slot) + 1) * 2
  return reserve.slice(offset, offset + 2)
}

function potential(ctx, slot) {
  const cfg = ctx.allFoes[slot].cfg
  return cfg.fraction * cfg.maxHp + children(ctx, slot).reduce((hp, s) => hp + potential(ctx, s), 0)
}

export function prepareDivisions(api, batch) {
  const { state: st, ctx } = api
  const { slots } = st.field
  const gone = batch[0].defeated
  const living = slots.filter((_, p) => !gone.includes(p))
  const incoming = []
  const last = new Map()
  for (const { position: p, entry } of batch) {
    const id = ctx.foes[p].cfg.attackId
    if (!joyForm(id)) continue
    const source = slots[p]
    const root = group(ctx, source)
    const params = skillInfo(id * 100 + 5).params
    const next = children(ctx, source)
    const n = Math.min(next.length, 5 - living.length)
    const data = (entry.defeat.division = { root, children: next.slice(0, n), last: false })
    last.set(root, data)
    if (next.length > n) {
      const omitted = next.slice(n).reduce((hp, s) => hp + potential(ctx, s), 0)
      st.shared.omittedHP = (st.shared.omittedHP ?? 0) + omitted
      data.omitted = omitted
    }
    for (const [i, slot] of data.children.entries()) {
      const middle = ctx.allFoes[slot].cfg.attackId === 5023011
      incoming.push({ slot, from: p, delay: params[(middle ? 1 : 4) + i], bar: params[middle ? 7 : 8] })
      living.push(slot)
    }
    if (n) {
      data.punchline = params[6]
      gainJoke(api, data.punchline)
    }
    for (const seat of seats(st, ctx)) {
      const pool = statusOf(st, ctx, seat).threats
      if (pool?.bliss?.source === source) delete pool.bliss
    }
  }
  for (const [root, result] of last) result.last = !living.some((s) => group(ctx, s) === root)
  for (const { entry } of batch)
    if (entry.defeat.division && !entry.defeat.division.last)
      st.shared.continuations = (st.shared.continuations ?? 0) + 1
  return incoming.length ? { incoming, arrivals: [], skillName: 'Разделение Источника отрады' } : undefined
}

// Retain adjacency when several deaths resolve simultaneously. Insert a
// pair around its old position, faster child on the outer edge. Reflect
// the complete row to prefer an existing focus when two centres are legal.
export function divisionOrder(count, defeated, incoming) {
  const line = formation(count).flatMap((p) => {
    if (!defeated.includes(p)) return [p]
    const pair = incoming.flatMap(({ from }, i) => (from === p ? [count + i] : []))
    return p > 0 && p % 2 === 0 ? pair.reverse() : pair
  })
  const mid = Math.floor(line.length / 2)
  if (line.length % 2 === 0 && line[mid - 1] < line[mid]) line.reverse()
  const order = []
  formation(line.length).forEach((p, i) => {
    order[p] = line[i]
  })
  for (const [i, x] of incoming.entries()) x.position = order.indexOf(count + i)
  return order
}

// FirstHit prefers an unmarked target and respects Taunt. Later hits
// remove MainTarget before drawing again. Assist_01_Damage excludes
// this hit’s MainTarget, except when no other ally can receive it.
export function joyVolley(st, ctx, hit, info) {
  const p = hit.position
  let assistants = 0
  for (const [i, f] of ctx.foes.entries()) {
    if (i === p || !joyForm(f.cfg.attackId)) continue
    const en = targetAt(st, i)
    if (!en.broken && !en.defeat && !frozenAt(st, i) && !extraState(st, i).skipControlledTurn) assistants++
  }
  const [, chance, factor, refund] = skillInfo(hit.id).params
  const all = seats(st, ctx)
  const solo = st.shared.territory
  const taunt = forcedTarget(st, ctx, p)
  const line = solo != null ? [solo] : all
  const marked = new Set(line.filter((i) => statusOf(st, ctx, i)?.threats?.bliss))
  const effects = {}
  const weights = {}
  const hits = []
  let first
  function strike(seat, assist) {
    const scale = assist ? factor : 1
    hits.push(seat)
    weights[seat] = (weights[seat] ?? 0) + scale
    const bucket = (effects[seat] ??= [])
    const rate = chance * scale
    const success = !st.rng || roll(st, 'joy:bliss', rate)
    const last = bucket.find((e) => e.chance === rate)
    if (!last) bucket.push({ kind: 'bliss', chance: rate, success, attempts: 1, landed: Number(success) })
    else {
      last.attempts++
      if (success) {
        last.landed++
        last.success = true
      }
    }
    if (success) marked.add(seat)
  }
  for (let n = 0; n < hit.bounces; n++) {
    const unmarked = line.filter((i) => !marked.has(i))
    const choices = !n && line.includes(taunt) ? [taunt] : n < 3 && unmarked.length ? unmarked : line
    const probabilities = all.map((i) => (choices.includes(i) ? 1 / choices.length : 0))
    if (!n) first = probabilities
    const primary = draw(st, all, probabilities, true)
    strike(primary, false)
    for (let i = 0; i < assistants; i++) {
      const other = line.filter((j) => j !== primary)
      const seat = other.length
        ? draw(
            st,
            other,
            other.map(() => 1 / other.length),
            true,
          )
        : primary
      strike(seat, true)
    }
  }
  const targets = [...new Set(hits)]
  const path = hits.map((i) => idOf(ctx, i))
  info.joy = { assistants, factor, main: hit.bounces }
  info.repeat = true
  info.bounces = hits.length
  hit.bliss = { effects, refund, source: st.field?.slots[p] ?? p }
  hit.volley = {
    targets,
    counts: targets.map((i) => weights[i]),
    targeting: {
      focus: path[0],
      path,
      odds: distribution(ctx, all, first),
      reason: solo != null ? 'territory' : taunt != null ? 'taunt' : st.rng ? 'draw' : 'uniform',
    },
  }
}

export function joyEffect(api, hit, seat) {
  const { effects, source, refund } = hit.bliss
  const actions = effects[seat]
  if (actions.some((t) => t.success)) {
    const pool = (api.custom.threats ??= {})
    pool.bliss = { source, refund }
    markApplied(api, 'bliss')
  }
  return actions
}

export function consumeBliss(api, entry) {
  const pool = api.custom.threats
  const { refund: chance } = pool.bliss
  delete pool.bliss
  const before = api.state.sp
  const success = !api.state.rng || roll(api.state, 'joy:refund', chance)
  if (success) api.gainSP(1)
  entry.bliss = { success, chance, restored: api.state.sp - before }
}

// The spiral is a theft, not SP spent by any hero. Mark removal and
// delay take effect even when there are no points left to steal.
export function spiral(api, hit) {
  const mark = api.custom.threats?.bliss
  if (!mark) return
  delete api.custom.threats.bliss
  const [, pct, amount] = skillInfo(hit.id).params
  const loss = Math.min(amount, api.state.sp)
  api.state.sp -= loss
  hit.spiral.spLost = (hit.spiral.spLost ?? 0) + loss
  delay(api.unit, pct)
  return { kind: 'delay', success: true, chance: 1, delay: (pct * 10000) / api.unit.spdCur }
}
