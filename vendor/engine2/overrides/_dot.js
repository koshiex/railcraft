import { debuff } from '../random.js'
import { recordDebuff } from './1308_acheron.js'
import { clearEidolons, clearTraces } from './_util.js'

const labels = { Wind: 'Выветривание', Physical: 'Кровотечение', Fire: 'Горение', Thunder: 'Шок' }

// DoT records use the simulator's target indices. A separate stream per
// target keeps the primary roll stable as more enemies enter the scenario.
export function lands(api, label, base, position = 0, status = false) {
  if (!api.state.rng && !status) return true
  return debuff(api, label + ' · цель ' + (position + 1), base, status, api.entry, position)
}

export function prepare(kit) {
  clearTraces(kit)
  clearEidolons(kit)
  for (const skill of kit.skills) {
    skill.effects = []
    skill.specials = []
    skill.hits = skill.hits.filter((h) => h.dmgType !== 'dot')
  }
  return kit
}

export function cone(api, id) {
  const lc = api.member.member.lightcone
  if (String(lc?.id) === id) return api.ctx.data.lightcones[id].params[(lc.superimposition || 1) - 1]
}

export function technique(api) {
  if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
}

import { affectedPositions } from '../targets.js'
export { affectedPositions }

// Target indices are shared with Kafka and Arcana. Bounce-only attacks
// rotate over available enemies deterministically.
export function targets(api) {
  const positions = new Set()
  for (const h of api.skill.hits) {
    if (h.trigger || h.dmgType === 'dot' || !h.mult) continue
    if (h.position != null) positions.add(h.position)
    else if (h.positions) for (const p of h.positions) positions.add(p)
    else if (h.target === 'random') {
      const start = positions.size
      for (let j = 0; j < h.count; j++) positions.add((j + start) % api.ctx.enemyCount)
    } else {
      for (const i of affectedPositions(api.ctx.enemyCount, h.target)) positions.add(i)
    }
  }
  return [...positions]
}

export function apply(api, element, position, mult, remaining, options = {}) {
  if (element === 'Fire' && api.ctx.foes[position].cfg.burnImmune) return
  const { hpCap, stacks = 1, variant = '' } = options
  const key = [api.member.charId, element, position, variant].join(':')
  const current = api.enemy().dots.find((d) => d.key === key)
  // Replace the record's hit instead of mutating the shared hit on every
  // clone of a search branch. Ticks use the owner's live ATK.
  const hit = {
    scaling: 'atk',
    target: 'single',
    element,
    mult,
    hpCap,
    dmgType: 'dot',
    position,
    dotKey: key,
  }
  const next = { key, name: labels[element], owner: api.index, position, hit, stacks, remaining }
  if (current) Object.assign(current, next)
  else api.enemy().dots.push(next)
  recordDebuff(api, position)
  api.inflicted(position, key)
}

export function matching(api, element, position = 0) {
  return api.enemy().dots.filter((d) => {
    const hit = d.hit ?? api.ctx.members[d.owner].skills[d.skillSlot]?.hits[d.hitIdx]
    return (
      hit &&
      (hit.element || api.ctx.members[d.owner].element) === element &&
      affectedPositions(api.ctx.enemyCount, hit.target, d.position).includes(position)
    )
  })
}

// Since Novaflare, Arcana also counts as Burn, Shock and Bleed.
export function afflicted(api, element, position = 0) {
  return api.state.custom['1307']?.arcana?.[position] > 0 || matching(api, element, position).length > 0
}

export function detonate(api, ratios, element) {
  for (const dot of api.enemy().dots) {
    const hit = dot.hit ?? api.ctx.members[dot.owner].skills[dot.skillSlot]?.hits[dot.hitIdx]
    if (!hit || (element && (hit.element || api.ctx.members[dot.owner].element) !== element)) continue
    for (const position of affectedPositions(api.ctx.enemyCount, hit.target, dot.position)) {
      const ratio = ratios[position]
      if (!ratio) continue
      const output = { ...hit, target: 'single', position, mult: hit.mult * ratio, dotKey: dot.key }
      if (hit.hpCap) output.hpCap = hit.hpCap * ratio
      api.dealAs(
        dot.owner,
        output,
        dot.name + ' · ' + Math.round(ratio * 10000) / 100 + '% · цель ' + (position + 1),
        api.entry,
      )
    }
  }
  // Arcana is not a registered DoT. Resolve it after the other debuffs
  // have already contributed their stacks.
  const swan = api.findMember('1307')
  if (swan >= 0) api.ctx.members[swan].hooks.resolveArcana?.(api, ratios, api.entry, swan)
}
