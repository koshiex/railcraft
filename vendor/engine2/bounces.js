// https://www.prydwen.gg/star-rail/characters/trailblazer-harmony/
// https://www.prydwen.gg/star-rail/characters/lingsha/
import { uniform } from './random.js'
import { affectedPositions, targetAt } from './targets.js'

// An initial aimed hit followed by equally strong bounces. Use the resolved
// skill to preserve ranks, E1/E6 counts and equipment-dependent modifiers.
export function aimedSkill(skill, main = 30) {
  const [first, bounce] = skill.hits
  const parts = [{ main, hits: [first] }]
  for (let j = 0; j < bounce.count; j++) parts.push({ random: 15, hits: [{ ...bounce, count: 1 }] })
  return { ...skill, toughness: { ...skill.toughness, parts } }
}

// GlobalTaskListTemplate.Bounce_SelectTarget (4.7): re-evaluate before
// each ordinary impact. If all enemies are in limbo, the attack can still
// finish on them. Paid bounces have a separate stop rule in livingBounce.
export function bouncePool(st, ctx, preference) {
  const all = affectedPositions(ctx.enemyCount, 'aoe')
  const live = st.shared.defeated && ctx.enemyCfg.defeatAll ? all.filter((p) => !targetAt(st, p).defeat) : all
  const pool = live.length ? live : all
  const candidates =
    preference &&
    pool.filter((p) => {
      const e = targetAt(st, p)
      return (
        !ctx.enemyCfg.alwaysBroken &&
        !e.broken &&
        e.toughness > 0 &&
        (ctx.foes[p].weak[preference] || e.debuffs.some((b) => b.stat === 'weak_' + preference))
      )
    })
  return candidates?.length ? candidates : pool
}
export function drawTarget(st, ctx, id, preference) {
  const targets = bouncePool(st, ctx, preference)
  if (ctx.enemyCount === 1) return 0
  return targets[Math.floor(uniform(st, 'bounce:' + id) * targets.length)]
}

export function aimedPart(hit, position, amount) {
  return {
    position,
    hits: [{ ...hit, count: 1, position }],
    ...(position === 0 ? { main: amount } : { other: amount }),
  }
}

// Additional damage restricted to a previous attack's recipients.
// A mean hit shares a single roll between the eligible positions.
export function randomHits(api, hit, positions, channel) {
  const n = positions.length
  const count = hit.count ?? 1
  if (!n || !count) return []
  if (!api.state.rng) return [{ ...hit, positions, count: count / n }]
  return Array.from({ length: count }, () => ({
    ...hit,
    count: 1,
    position: positions[n === 1 ? 0 : Math.floor(uniform(api.state, channel) * n)],
  }))
}

// Ordered area attacks and bounce groups, including a possible second
// damage type per impact. Only the direct hit depletes the Toughness bar.
export function bounceSkill(api, skill, hits, area, per, echoes = []) {
  const parts = []
  let total = 0
  const sampled = api.state.rng && !api.ctx.enemyCfg.defeatAll
  const split =
    sampled ||
    canBreakDuring(
      api,
      area,
      hits.filter((h) => h.target === 'random').reduce((n, h) => n + (h.count ?? 1) * per, 0),
    )
  for (const [i, h] of hits.entries()) {
    const group = echoes[i] ? [h, echoes[i]] : [h]
    if (h.target === 'aoe') {
      parts.push({ aoe: area, hits: group })
      continue
    }
    const count = h.count ?? 1
    total += count * per
    if (!split) parts.push({ random: per * count, hits: group })
    else
      for (let j = 0; j < count; j++) {
        if (sampled) {
          const position = drawTarget(api.state, api.ctx, api.member.charId)
          const part = aimedPart(h, position, per)
          if (echoes[i]) part.hits.push({ ...echoes[i], position, count: 1 })
          parts.push(part)
        } else parts.push({ random: per, hits: group.map((hit) => ({ ...hit, count: 1 })) })
      }
  }
  return { ...skill, hits: parts.flatMap((p) => p.hits), toughness: { aoe: area, random: total, parts } }
}

// Identical bounces can be grouped only while every target stays on the
// same side of its break threshold. In trials every target is drawn.
export function canBreakDuring(api, area, total) {
  const cfg = api.ctx.enemyCfg
  if (cfg.alwaysBroken || cfg.allowBreak === false || !total) return false
  const count = api.ctx.enemyCount
  const scale = 1 + Math.min(3, api.stats().bag.weaknessBreakEfficiency || 0)
  const limit = (area + total / count) * scale + 1e-8
  return affectedPositions(count, 'aoe').some((p) => {
    const enemy = api.enemy(p)
    return !enemy.broken && enemy.toughness <= limit
  })
}

// Evaluate immediately before a bounce whose next target must still be
// alive. The old occupant stays in the formation until the attack ends.
// A mean bounce deals one hit, divided between just the eligible enemies.
export function livingBounce(api, hit, amount) {
  const positions = affectedPositions(api.ctx.enemyCount, 'aoe').filter((p) => !api.enemy(p).defeat)
  const n = positions.length
  if (!n) return {}
  if (n === 1) return aimedPart(hit, positions[0], amount)
  if (api.state.rng) {
    const pick = Math.floor(uniform(api.state, 'bounce:' + api.member.charId) * n)
    return aimedPart(hit, positions[pick], amount)
  }
  return { random: amount, positions, hits: [{ ...hit, count: 1 / n, positions }] }
}

export function livePart(api, hits, amount, preference) {
  const { state, ctx } = api
  const positions = bouncePool(state, ctx, preference)
  if (state.rng || positions.length === 1) {
    const p = state.rng ? drawTarget(state, ctx, api.member.charId, preference) : positions[0]
    return {
      position: p,
      ...(p ? { other: amount } : { main: amount }),
      hits: hits.map((h) => ({ ...h, position: p, count: 1 })),
    }
  }
  return {
    positions,
    random: amount,
    hits: hits.map((h) => ({ ...h, positions, count: 1 / positions.length })),
  }
}

function finiteBounces(skill) {
  const parts = skill.toughness?.parts
  if (!parts) return skill
  let changed = false
  const next = []
  for (const part of parts) {
    const hit = part.hits?.[0]
    if (
      !hit ||
      !part.random ||
      part.main ||
      part.adjacent ||
      part.aoe ||
      part.positions ||
      !part.hits.every(
        (h) =>
          h.position == null &&
          !h.positions &&
          !h.spread &&
          ['bounce', 'random'].includes(h.target) &&
          (h.count ?? 1) === (hit.count ?? 1),
      )
    ) {
      next.push(part)
      continue
    }
    const count = hit.count ?? 1
    if (!Number.isInteger(count) || count < 1) {
      next.push(part)
      continue
    }
    changed = true
    for (let k = 0; k < count; k++)
      next.push((api) => livePart(api, part.hits, part.random / count, part.prefer))
  }
  return changed ? { ...skill, toughness: { ...skill.toughness, parts: next } } : skill
}

// Plan independent draws before the first hook, so Hysilens, Silver Wolf
// and Quantum Entanglement can observe the same recipients as the damage
// engine. Functions are lazy because some attacks depend on earlier hits.
export function sampleBounces(st, ctx, i, skill) {
  if (ctx.enemyCfg.defeatAll) return finiteBounces(skill)
  const parts = skill.toughness?.parts
  if (!st.rng || !parts || !parts.some((p) => p.random && p.hits?.length === 1)) return skill
  const sampled = []
  let changed = false
  for (const part of parts) {
    const hit = part.hits?.[0]
    if (
      !part.random ||
      part.hits?.length !== 1 ||
      part.main ||
      part.aoe ||
      part.adjacent ||
      hit.position != null ||
      hit.positions ||
      !['random', 'bounce'].includes(hit.target)
    ) {
      sampled.push(part)
      continue
    }
    const count = hit.count ?? 1
    const id = ctx.members[i].charId
    for (let j = 0; j < count; j++) {
      const draw = () => aimedPart(hit, drawTarget(st, ctx, id, part.prefer), part.random / count)
      sampled.push(part.prefer ? draw : draw())
    }
    changed = true
  }
  if (!changed) return skill
  const allKnown = sampled.every((p) => p.hits)
  return {
    ...skill,
    hits: allKnown ? sampled.flatMap((p) => p.hits) : skill.hits,
    toughness: { ...skill.toughness, parts: sampled },
  }
}
