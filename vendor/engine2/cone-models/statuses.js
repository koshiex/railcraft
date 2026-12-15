// Success, duration and damage modifiers follow the individual recipient.
import { debuff } from '../random.js'
import { affectedPositions } from '../targets.js'
import { recordDebuff } from '../overrides/1308_acheron.js'

export function tryStatus(api, name, chance, position = 0) {
  if (!debuff(api, name + ' · цель ' + (position + 1), chance, false, api.entry, position)) return false
  recordDebuff(api, position)
  return true
}
export function applyToTargets(api, targets, name, chance, effect) {
  const positions = Array.isArray(targets) ? targets : affectedPositions(targets, 'aoe')
  for (const i of positions) {
    if (tryStatus(api, name, chance, i)) api.addDebuff(effect, i)
  }
}

// A hit packet can describe several impacts on each affected enemy. For
// unpositioned bounces, only the focused target is modeled.
export function eachImpact(api, resolve) {
  const { factors: f, targets } = api.result
  const h = api.hit
  if (!f || !targets || h.additional || ['dot', 'break', 'additional'].includes(h.dmgType)) return
  const count = Math.max(1, Math.round((f.critWeights?.length ?? f.rolls) / targets))
  const start = h.position ?? Number(h.target === 'adjacent')
  for (let i = 0; i < targets; i++) resolve(h.positions?.[i] ?? i + start, count, targets)
}
// https://www.prydwen.gg/star-rail/light-cones/lies-dance-on-the-breeze/
export function liesDance(api, p) {
  const n = api.ctx.enemyCount
  const base = { stat: 'defShred', duration: p[3] }
  applyToTargets(api, n, 'Ложь · обман', p[1], { ...base, key: 'cipher:lost', value: p[2] })
  if (api.stats().spd >= p[6]) {
    applyToTargets(api, n, 'Ложь · кража', p[4], { ...base, key: 'cipher:stolen', value: p[5] })
  }
}

// https://www.prydwen.gg/star-rail/light-cones/long-road-leads-home/
export function longRoad(api, p) {
  applyToTargets(api, [api.position ?? 0], 'Обугливание', p[1], {
    key: 'fugue:cone',
    stat: 'vuln_break',
    value: p[2],
    duration: p[3],
    maxStacks: p[4],
  })
}
