// Store the multiplier of each successful cast on its recipient. A resisted
// Ultimate does not turn an earlier Technique Freeze into a stronger one.
import { extraState } from '../targets.js'
import { debuff } from '../random.js'
import { recordDebuff } from './1308_acheron.js'

export function inflictFreeze(api, kind, chance, position, mult, entry = api.entry) {
  if (api.ctx.opts.ignoreConditions || !debuff(api, kind, chance, 'freeze', entry, position)) return false
  const frozen = (api.custom.frozen ??= Array(api.ctx.enemyCount).fill(0))
  frozen[position] = mult
  recordDebuff(api, position, entry)
  return true
}

export function clearFreeze(api) {
  if (api.custom.frozen) api.custom.frozen[api.position] = 0
}

export function tickFreeze(api, hit = {}, label = 'Заморозка') {
  const frozen = api.custom.frozen
  if (!frozen) return
  const groups = new Map()
  for (const p of api.positions) {
    const mult = frozen[p]
    if (!mult) continue
    if (!groups.has(mult)) groups.set(mult, [])
    groups.get(mult).push(p)
    frozen[p] = 0
    extraState(api.state, p).skipFrozenTurn = true
  }
  for (const [mult, positions] of groups)
    api.deal({ mult, positions, additional: true, dmgType: 'additional', ...hit }, label)
}
