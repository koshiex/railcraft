// https://www.prydwen.gg/star-rail/characters/herta/
// https://hsr.keqingmains.com/misc/4s-at-a-glance/
// Each enemy can add one spin, even when a previous spin puts it below
// half. A DoT ticking outside an attack never queues an extra spin.
// https://www.reddit.com/r/HonkaiStarRail/comments/1e0kc4y/
import { erudition, hpFraction } from './_erudition.js'
import { frozenAt } from '../equipment.js'

function above(api) {
  const limit = api.skillOf('talent').params[0]
  return Array.from({ length: api.ctx.enemyCount }, (_, p) => hpFraction(api, p) > limit)
}

function queue(api, before) {
  if (!before) return
  const now = above(api)
  for (let p = 0; p < before.length; p++) {
    if (!before[p] || now[p] || api.custom.triggered[p]) continue
    api.custom.triggered[p] = true
    api.custom.spins++
  }
}

// Keep the whole chain in one follow-up so ally reactions trigger once.
// The energy and E2 stacks count only spins that actually fired.
function twirl(api) {
  const t = api.skillOf('talent')
  const hit = { scaling: 'atk', target: 'aoe', element: 'Ice', dmgType: 'fua', mult: t.params[1] }
  const before = above(api)
  const action = { ...t, slot: 'fua', hits: [hit], energyGain: 0 }
  // A previous wipe may have banked more spins than there are enemies.
  // During this attack only the current formation can cross the threshold.
  const available = before.filter((high, i) => high && !api.custom.triggered[i]).length
  const parts = Array.from({ length: api.custom.spins + available }, (_, idx) => () => {
    if (idx) {
      if (api.ctx.enemyCfg.reinforcements && before.every((_, p) => api.enemy(p).defeat)) {
        api.custom.spins = 0
        return {}
      }
      queue(api, before)
    }
    if (!api.custom.spins) return {}
    api.custom.spins--
    action.energyGain += t.energyGain
    if (api.eidolon >= 2) api.addBuff({ key: 'herta:e2', stat: 'critRate', value: 0.03, maxStacks: 5 })
    return { hits: [{ ...hit, idx }], aoe: t.toughness.aoe }
  })
  action.toughness = { parts }
  api.cast(action, { code: 'F' })
}

function ownSpin(api) {
  return api.actor === api.index && api.skill.slot === 'fua'
}

export const override = erudition({
  hooks: {
    onBattleStart(api) {
      api.custom.snapshots = []
      api.custom.triggered = []
      api.custom.spins = 0
      if (api.ctx.opts.techniques)
        api.addBuff({ key: 'herta:technique', stat: 'atkPct', value: 0.4, duration: 3 })
      if (api.eidolon >= 4) api.addBuff({ key: 'herta:e4', stat: 'dmgBonus_fua', value: 0.1 })
    },
    onDefeat(api) {
      // When the attack left no valid target, wait for a later attack
      // instead of immediately spinning into a completely new formation.
      if (api.defeated.length === api.ctx.enemyCount) api.custom.waitForTarget = true
    },
    onReinforcement(api) {
      api.custom.triggered[api.position] = false
    },
    onAnyActionStart(api) {
      if (!api.isAttack || ownSpin(api)) return
      api.custom.waitForTarget = false
      api.custom.snapshots.push(above(api))
    },
    bonusAgainst(api, hit, p) {
      if (hit.dmgType === 'skill') {
        const params = api.skillOf('skill').params
        return hpFraction(api, p) >= params[1] ? params[2] + 0.25 : 0
      }
      return hit.dmgType === 'ult' && frozenAt(api.state, p) ? 0.2 : 0
    },
    onAction(api) {
      const { slot } = api.skill
      if (api.phase === 'before') {
        if (slot === 'basic') api.custom.extra = api.eidolon >= 1 && hpFraction(api) <= 0.5
      } else {
        if (slot === 'ult' && api.eidolon >= 6)
          api.addBuff({ key: 'herta:e6', stat: 'atkPct', value: 0.25, duration: 1 })
        if (slot === 'basic' && api.custom.extra)
          api.deal(
            { scaling: 'atk', mult: 0.4, target: 'single', dmgType: 'additional', additional: true },
            'Герта · E1',
            api.entry,
          )
      }
    },
    // Jade and other allied effects add damage in onAnyAction. Inspect HP
    // only after all of them have resolved, irrespective of slot order.
    onDebuffsResolved(api) {
      if (api.isAttack && !ownSpin(api)) queue(api, api.custom.snapshots.pop())
    },
    onAttackResolved(api) {
      if (!ownSpin(api) && !api.custom.waitForTarget && api.custom.spins) twirl(api)
    },
  },
})
