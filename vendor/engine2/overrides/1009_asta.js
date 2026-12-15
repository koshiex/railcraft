// https://hsr.keqingmains.com/asta/
// Track a distribution of 0–5 stacks. A bounce hitting the same enemy
// twice can't grant a second charge. Estimate the buff by its mean.
import { dropEffects, skillBySlot } from './_util.js'
import { apply } from './_dot.js'
import { debuff } from '../random.js'
import { aimedSkill } from '../bounces.js'
import { hitPositions } from '../targets.js'
function charge(api, delta) {
  const [value, max] = api.skillOf('talent').params
  const current = api.custom.distribution ?? [1]
  const next = Array(max + 1).fill(0)
  for (let i = 0; i < current.length; i++)
    for (const [n, p] of delta) next[Math.max(0, Math.min(i + n, max))] += current[i] * p
  api.custom.distribution = next
  const mean = next.reduce((sum, p, i) => sum + i * p, 0)
  api.addBuff({ key: 'asta:charge', stat: 'atkPct', value: mean * value }, 'team')
  api.addBuff({ key: 'asta:a6', stat: 'defPct', value: mean * 0.06 })
  if (api.eidolon >= 4)
    api.addBuff({
      key: 'asta:e4',
      stat: 'energyRegen',
      value: 0.15 * next.slice(2).reduce((a, b) => a + b, 0),
    })
}
// At most 32 subsets for five enemies. Preserve membership so an
// individual Fire implant only contributes on paths that actually hit it.
function distinct(values, bounces) {
  const n = values.length
  let probabilities = new Map([[1, 1]])
  for (let j = 0; j < bounces; j++) {
    const next = new Map()
    for (const [mask, p] of probabilities)
      for (let k = 0; k < n; k++) {
        const after = mask | (1 << k)
        next.set(after, (next.get(after) ?? 0) + p / n)
      }
    probabilities = next
  }
  return [...probabilities].map(([mask, p]) => [
    values.reduce((sum, v, k) => sum + (mask & (1 << k) ? v : 0), 0),
    p,
  ])
}
export const override = {
  patchKit(kit, member) {
    dropEffects(kit, () => true)
    const skill = skillBySlot(kit, 'skill')
    const bounces = member.eidolon >= 1 ? 5 : 4
    skill.hits[1].count = bounces
    skill.energyGain *= 1 + bounces
    skill.toughness = { main: 30, random: 15 * bounces }
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    return kit
  },
  hooks: {
    resolveCast(api) {
      if (api.skill.slot === 'skill') return aimedSkill(api.skill)
    },
    onBattleStart(api) {
      api.addBuff({ key: 'asta:a4', stat: 'dmgBonus_Fire', value: 0.18 }, 'team')
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onTurnStart(api) {
      if (api.unit.turns > 1 && !api.custom.keep) charge(api, [[api.eidolon >= 6 ? -2 : -3, 1]])
      api.custom.keep = false
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params } = api.skill
      if (slot === 'ult') {
        if (api.eidolon >= 2) api.custom.keep = true
        api.addBuff({ key: 'asta:speed', stat: 'spd', value: params[0], duration: params[1] }, 'team')
        return
      }
      if (slot === 'basic' && !api.ctx.opts.ignoreConditions && debuff(api, 'asta:burn', 0.8, 'burn'))
        apply(api, 'Fire', 0, params[0] * 0.5, 3)
      const fire = (p) =>
        api.ctx.foes[p].weak.Fire || api.enemy(p).debuffs.some((b) => b.stat === 'weak_Fire')
      if (api.state.rng) {
        const positions = hitPositions(api.entry, api.member.charId)
        charge(api, [[positions.length + positions.filter(fire).length, 1]])
        return
      }
      const values = Array.from({ length: api.ctx.enemyCount }, (_, p) => (fire(p) ? 2 : 1))
      if (slot === 'skill') charge(api, distinct(values, api.skill.hits[1].count))
      else charge(api, [[slot === 'technique' ? values.reduce((a, b) => a + b, 0) : values[0], 1]])
    },
  },
}
