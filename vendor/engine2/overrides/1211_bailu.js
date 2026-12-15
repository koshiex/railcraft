// https://www.prydwen.gg/star-rail/characters/bailu/
import { dropEffects } from './_util.js'
import { character, party, restore, lowest, killingBlow } from '../health.js'
function invigorate(api) {
  for (let i = 0; i < api.teamSize; i++) {
    const buff = api.getBuff('bailu:invigorate', i)
    const duration = buff ? buff.remaining + 1 : api.skillOf('ult').params[2]
    api.addBuff({ key: 'bailu:invigorate', stat: 'invigoration', duration, value: 1 }, i)
    if (!buff) api.custom.charges[i] = api.skillOf('talent').params[4] + 1
  }
}
function heal(api, t, base) {
  const before = t.pool.hpRatio ?? 1
  const amount = restore(api, t, base)
  if (!t.kind && before + amount / t.max > 1)
    api.addBuff({ key: 'bailu:hp', stat: 'hpPct', value: 0.1, duration: 2 }, t.i)
}
function end(api, i) {
  api.removeBuff('bailu:invigorate', i)
  api.custom.charges[i] = 0
  if (api.eidolon >= 1 && (character(api, i).pool.hpRatio ?? 1) >= 1) api.gainEnergy(8, i, { regen: true })
}
export const override = {
  patchKit(kit) {
    return dropEffects(kit, () => true)
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charges = Array(api.teamSize).fill(0)
      if (api.ctx.opts.techniques) invigorate(api)
    },
    onEnemyAttack(api) {
      const p = api.skillOf('talent').params
      for (const j of api.targets)
        if (!killingBlow(api, j) && api.getBuff('bailu:invigorate', j)) {
          heal(api, character(api, j), api.stats().hp * p[0] + p[1])
          if (--api.custom.charges[j] <= 0) end(api, j)
        }
    },
    onAnyTurnEnd(api) {
      if (api.custom.charges[api.actor] && !api.getBuff('bailu:invigorate', api.actor)) end(api, api.actor)
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params: p } = api.skill
      const hp = api.stats().hp
      if (slot === 'skill') {
        // Fixed bounce rule for repeatable comparisons: lowest remaining HP.
        for (let i = 0; i <= p[3]; i++) {
          const target = i === 0 ? character(api, api.member.allyTarget) : lowest(party(api))
          heal(api, target, (hp * p[0] + p[1]) * (1 - p[2]) ** i)
          if (api.eidolon >= 4 && !target.kind)
            api.addBuff(
              { key: 'bailu:e4', stat: 'dmgBonus', value: 0.1, maxStacks: 3, duration: 2 },
              target.i,
            )
        }
      }
      if (slot === 'ult') {
        for (const t of party(api)) heal(api, t, hp * p[0] + p[1])
        invigorate(api)
        if (api.eidolon >= 2) api.addBuff({ key: 'bailu:e2', stat: 'outgoingHeal', value: 0.15, duration: 2 })
      }
    },
  },
}
