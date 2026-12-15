// HSR Wiki /Aggro and https://www.hoyolab.com/article/20007275
// https://hsr.keqingmains.com/march-7th/ (Shield condition is dynamic)
// https://hsr.keqingmains.com/q/yunli-quickguide/ (Lynx and Dance at Sunset)
import { spirits } from '../../shared/spirits.js'
import { isSpirit, ownerOf, seats, buffsOf, statusOf, idOf } from './recipients.js'
import { uniform } from './random.js'
import { recipientDebuffs } from './equipment.js'

export const weightedTarget = (mode) => mode === 'aggro' || mode === 'blast'

// Apply modifiers additively. Yanqing modifies base aggro during Soulsteel Sync.
export function weights(st, ctx, line = seats(st, ctx)) {
  return line.map((i) => {
    const m = ctx.members[ownerOf(i)]
    if (isSpirit(i)) {
      const { aggro, bonus = 0 } = spirits[m.charId]
      return aggro * (1 + bonus)
    }
    const id = m.charId
    const custom = st.custom[id]
    const hp = custom.hpRatio ?? 1
    const has = (key) => st.units[i].buffs.some((b) => b.key === key)
    const cone = m.member.lightcone?.id
    let base = m.ch.base.aggro
    let bonus = 0
    if (id === '1104') bonus += 3
    if (id === '1209' && has('yan:rate')) base *= 0.4
    // Seele's original A2 was replaced in Novaflare.
    if ((id === '1002' || id === '1206') && hp <= 0.5) bonus -= 0.5
    if (has('blade:hell') || (id === '1507' && custom.fury)) bonus += 10
    for (const b of st.units[i].buffs) if (b.stat === 'aggro') bonus += b.value
    if (has('march:shield') && hp >= 0.3) bonus += 5
    if (['Knight', 'Warrior'].includes(m.ch.path) && has('lynx:response')) bonus += 5
    if (m.ch.path === 'Knight' && (cone === '21009' || cone === '23005')) bonus += 2
    if (m.ch.path === 'Warrior' && cone === '23030') bonus += 5
    return base * (1 + bonus)
  })
}

export function forcedTarget(st, ctx, position) {
  const parry = ctx.members.findIndex((m) => m.charId === '1221' && st.custom[m.charId].parry)
  if (parry >= 0 && !st.custom[ctx.members[parry].charId].abducted) return parry
  let taunt
  for (const b of recipientDebuffs(st, position)) {
    if (b.stat === 'taunt' && (!taunt || (b.order ?? 0) >= (taunt.order ?? 0))) taunt = b
  }
  return taunt && !st.custom[ctx.members[taunt.src]?.charId]?.abducted ? taunt.src : undefined
}

export function draw(st, line, chances, bounce = false) {
  if (st.rng) {
    let u = uniform(st, bounce ? 'incoming:bounce' : 'incoming:target')
    for (let i = 0; i < chances.length; i++) {
      u -= chances[i]
      if (u < 0) return line[i]
    }
    return line[chances.findLastIndex((p) => p > 0)]
  }
  // A hit is discrete. Retain each slot's unserved fraction between enemy
  // turns, so the deterministic run does not give every hit to the tank.
  const credit = (st.shared[bounce ? 'bounceCredit' : 'aggroCredit'] ??= [])
  let best = line[chances.findIndex((p) => p > 0)]
  for (const [i, chance] of chances.entries()) {
    if (!chance) continue
    const seat = line[i]
    credit[seat] = (credit[seat] ?? 0) + chance
    if (credit[seat] > credit[best] + 1e-12) best = seat
  }
  credit[best]--
  return best
}

export function distribution(ctx, line, chances) {
  const odds = line.map((slot, index) => ({ charId: idOf(ctx, slot), chance: chances[index] }))
  // Keep every hero visible to the reader, even when the arm makes
  // the odds of being selected exactly zero.
  for (const m of ctx.members) if (!line.includes(m.idx)) odds.push({ charId: m.charId, chance: 0 })
  return odds
}
function repeated(hits) {
  const targets = [...new Set(hits)]
  return { targets, counts: targets.map((i) => hits.filter((x) => x === i).length) }
}

// TauntOrRandomEnemy uses RandomByAggroWhenFail=false. Only the first
// recipient is forced. Subsequent bounces pick any other eligible ally.
function volley(st, ctx, hit, line) {
  const solo = st.shared.territory
  const taunt = forcedTarget(st, ctx, hit.position)
  const forced = solo ?? taunt
  const chances = line.map((i) => (forced == null ? 1 / line.length : Number(i === forced)))
  let previous = forced ?? draw(st, line, chances, true)
  const hits = [previous]
  for (let j = 1; j < hit.bounces; j++) {
    if (solo == null && line.length > 1) {
      const choices = line.map((i) =>
        hit.repeat ? 1 / line.length : i === previous ? 0 : 1 / (line.length - 1),
      )
      previous = draw(st, line, choices, true)
    }
    hits.push(previous)
  }
  const path = hits.map((i) => idOf(ctx, i))
  const odds = distribution(ctx, line, chances)
  const reason = solo != null ? 'territory' : taunt != null ? 'taunt' : st.rng ? 'draw' : 'uniform'
  return { ...repeated(hits), targeting: { focus: path[0], reason, odds, path } }
}

// Uniform sampling without replacement. A paired ability cannot
// manufacture a second target if only one valid recipient exists.
export function pairOf(st, ctx, position, heroesOnly = false) {
  const solo = st.shared.territory
  if (solo != null) return [solo]
  const line = seats(st, ctx).filter((s) => !heroesOnly || !isSpirit(s))
  if (line.length < 2) return line
  const taunt = forcedTarget(st, ctx, position)
  if (taunt != null && !heroesOnly) return [taunt]
  const first =
    taunt ??
    draw(
      st,
      line,
      line.map(() => 1 / line.length),
      true,
    )
  const second = draw(
    st,
    line,
    line.map((i) => (i === first ? 0 : 1 / (line.length - 1))),
    true,
  )
  return [first, second]
}

export function fishTargets(st, ctx, hit, line) {
  const n = line.length > 2 ? 2 : 1
  const open =
    n === 1 ? line.slice() : line.filter((i) => !buffsOf(st, ctx, i).some((b) => b.key === hit.effect.key))
  const chosen = []
  const pointer = st.shared.nextFish ?? 0
  for (let j = 0; j < n && open.length; j++) {
    const index = st.rng
      ? Math.floor(uniform(st, 'incoming:fish') * open.length)
      : open.indexOf(open.find((i) => i >= pointer) ?? open[0])
    chosen.push(open.splice(index, 1)[0])
  }
  if (!st.rng && chosen.length) st.shared.nextFish = (chosen.at(-1) + 1) % 8
  return chosen
}

export function chooseTargets(st, ctx, hit) {
  if (hit.volley) return hit.volley
  if (hit.prisoner != null) return { targets: [hit.prisoner] }
  const line = seats(st, ctx).filter((i) => !hit.heroesOnly || !isSpirit(i))
  const solo = st.shared.territory
  if (hit.selected) {
    const targets = solo != null ? [solo] : hit.selected.filter((i) => line.includes(i))
    if (targets.length) return repeated(targets)
  }
  if (hit.bounces) return volley(st, ctx, hit, line)
  if (hit.sweep) {
    if (solo != null) return { targets: [solo] }
    return { targets: (hit.sweep === 'left' ? line : line.reverse()).slice(0, 3) }
  }
  if (!weightedTarget(hit.target))
    return { targets: solo != null ? [solo] : hit.target === 'all' ? line : [line[0]] }
  const taunt = forcedTarget(st, ctx, hit.position)
  const locked = line.includes(hit.locked) ? hit.locked : undefined
  const marked = line.includes(hit.marked) ? hit.marked : undefined
  const forced = solo ?? taunt ?? locked ?? marked
  // Monster_W1_Mecha04_00_AI:18–45 selects MaxRatio CurrentHP for
  // Dismantle. Ability:344–368 checks AllEnemy with ByRandom, without
  // excluding the previous victim. Use equal weights among exact ties.
  if (forced == null && hit.highest === 'hpRatio') {
    const hp = line.map((i) => statusOf(st, ctx, i).hpRatio ?? 1)
    const high = Math.max(...hp)
    const count = hp.filter((value) => value === high).length
    const chances = hp.map((value) => (value === high ? 1 / count : 0))
    const picked = count === 1 ? line[hp.indexOf(high)] : draw(st, line, chances, true)
    const targeting = { focus: idOf(ctx, picked), reason: 'hpRatio', odds: distribution(ctx, line, chances) }
    return { targets: [picked], targeting }
  }
  const values = forced != null ? line.map((i) => Number(i === forced)) : weights(st, ctx, line)
  if (forced == null && hit.release) for (const [k, seat] of line.entries()) if (isSpirit(seat)) values[k] = 0
  if (forced == null && line.includes(hit.exclude) && values.length > 1) values[line.indexOf(hit.exclude)] = 0
  if (forced == null && hit.highest === 'buffs') {
    const buffs = line.map((i) => buffsOf(st, ctx, i).filter((b) => !b.key?.startsWith('incoming:')).length)
    const highest = Math.max(...buffs)
    for (let i = 0; i < values.length; i++) if (buffs[i] !== highest) values[i] = 0
  }
  if (forced == null && hit.avoid) {
    const eligible = line.map((i) => !buffsOf(st, ctx, i).some((b) => b.key === 'incoming:' + hit.avoid))
    if (eligible.some(Boolean)) for (let i = 0; i < values.length; i++) if (!eligible[i]) values[i] = 0
  }
  if (forced == null && hit.prefer) {
    const preferred = line.map((i) => statusOf(st, ctx, i).threats?.[hit.prefer])
    if (preferred.some(Boolean)) for (let i = 0; i < values.length; i++) if (!preferred[i]) values[i] = 0
  }
  const total = values.reduce((n, v) => n + v, 0)
  const chances = values.map((v) => (total ? v / total : 1 / line.length))
  const focus = forced ?? draw(st, line, chances)
  const targets = [focus]
  if (hit.target === 'blast' && solo == null) {
    const pos = line.indexOf(focus)
    if (pos > 0) targets.push(line[pos - 1])
    if (pos + 1 < line.length) targets.push(line[pos + 1])
  }
  const reason =
    solo != null
      ? 'territory'
      : taunt != null
        ? 'taunt'
        : locked != null
          ? 'locked'
          : marked != null
            ? 'nemesis'
            : st.rng
              ? 'draw'
              : 'weighted'
  const odds = distribution(ctx, line, chances)
  return { targets, targeting: { focus: idOf(ctx, focus), reason, odds } }
}
