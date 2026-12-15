// Shared effects for the Erudition rotations. Conditions use live combat
// events even in strict mode.
import { hpLost } from '../enemy-health.js'
import { pickParams, relicBonuses } from '../effects.js'
import { attackPositions, affectedPositions } from '../targets.js'
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'

export function eruditionCount(api) {
  return api.ctx.members.filter((m) => m.ch.path === 'Mage').length
}

// A single-target attack always focuses position 0. Without a maximum HP
// the dummies remain full. Overkill never transfers to another target.
export function hpFraction(api, position = 0) {
  const hp = api.ctx.foes[position].cfg.maxHp
  if (!hp) return 1
  const en = api.state.enemy
  const target = position ? en.sides[position - 1] : en
  const received =
    api.ctx.enemyCfg.reinforcements || target.debt != null || target.selfLoss
      ? hpLost(target)
      : api.ctx.enemyCount === 1
        ? api.state.dmg
        : target.damage
  return Math.max(0, 1 - received / hp)
}

// Resolve ties (including unknown full HP) by first recipient and never
// retarget a fallen enemy before a reinforcement actually occupies its slot.
export function highestHP(api, positions = affectedPositions(api.ctx.enemyCount, 'aoe')) {
  let best,
    most = -1
  for (const p of positions) {
    if (api.enemy(p).defeat) continue
    const hp = (api.ctx.foes[p].cfg.maxHp ?? Infinity) * hpFraction(api, p)
    if (hp > most) {
      best = p
      most = hp
    }
  }
  return best
}

// Count distinct targets, never the number of hit segments. Ordinary random
// bounces have no position data, so only count their guaranteed target.
export function targetsHit(api) {
  return attackPositions(api).length
}

export function cone(api, id) {
  const lc = api.member.member.lightcone
  if (String(lc?.id) === id) return pickParams(api.ctx.data.lightcones[id].params, lc.superimposition)
}

// One attack action for all segments. Hit weights from Fribbels'
// Himeko and Jade stat calculations.
export function followUp(api, mult, weights, spins = 1) {
  const talent = api.skillOf('talent')
  const hits = weights.map((w, idx) => ({
    idx,
    scaling: 'atk',
    target: 'aoe',
    element: api.member.element,
    dmgType: 'fua',
    mult: mult * w,
  }))
  const aoe = talent.toughness.aoe * spins
  const parts = hits.map((hit) => ({ hits: [hit], aoe: aoe / hits.length }))
  api.cast(
    { ...talent, slot: 'fua', hits, toughness: { aoe, parts }, energyGain: talent.energyGain * spins },
    { code: 'F' },
  )
}

function duke(api, idx, retained = false) {
  if (!api.member.ch.duke) return
  const n = api.ctx.enemyCount
  const stacks = Math.min(8, retained ? n * idx : n * idx + (n + 1) / 2)
  api.addBuff({ key: 'er:duke', stat: 'atkPct', value: 0.06 * stacks, duration: 3 })
}

function jadeCone(api, first = false) {
  const p = cone(api, '23028')
  if (!p) return
  if (first)
    for (const t of ['fua', 'ult']) {
      api.addBuff({ key: 'er:hope:' + t, stat: 'defIgnore_' + t, value: p[5], duration: p[6] })
    }
  const stacks = Math.max(0, Math.min(p[4], Math.floor((api.stats().critDmg - p[1] + 1e-8) / p[2])))
  if (stacks) api.addBuff({ key: 'er:hope', stat: 'dmgBonus_fua', value: p[3] * stacks })
  else api.removeBuff('er:hope')
}

function actionGear(api) {
  const { slot, hits } = api.skill
  const before = api.phase === 'before'
  const flames = cone(api, '23041')
  if (flames && before && hits.length)
    api.addDebuff({ key: 'er:flames', stat: 'defShred', value: flames[1], duration: flames[3] })
  if (slot === 'fua') {
    duke(api, before ? 0 : hits.length, !before)
    if (before) jadeCone(api)
  }
  if (!before && slot === 'basic') jadeCone(api, true)
  if (slot === 'ult' && !before) {
    const p = cone(api, '23037')
    if (p && (api.skill.ultCost ?? api.member.energyMax) >= p[2]) api.gainSP(1)
    if (api.member.ch.scholar) api.custom.scholar = true
  }
  if (api.custom.scholar && ['skill', 'enhancedSkill'].includes(slot)) {
    if (before) api.addBuff({ key: 'er:scholar', stat: 'dmgBonus_skill', value: 0.25 })
    else {
      api.removeBuff('er:scholar')
      api.custom.scholar = false
    }
  }
}

export function erudition({ patchKit, hooks }) {
  return {
    patchKit(kit, member, ctx) {
      clearEidolons(kit)
      clearTraces(kit)
      for (const s of kit.skills) {
        s.effects = []
        s.specials = []
      }
      skillBySlot(kit, 'talent').hits = []
      const sets = relicBonuses(member.relics)
      kit.duke = sets.some((r) => r.id === '115' && r.pieces === 4)
      kit.scholar = sets.some((r) => r.id === '122' && r.pieces === 4)
      member.disabledEffects = [
        ...(member.disabledEffects || []),
        'lc:23028:1',
        'lc:23028:2',
        'lc:23037:3',
        'lc:23041:0',
        'lc:23041:1',
        'lc:23041:2',
        'relic:115:set4:0',
        'relic:122:set4:2',
        'relic:313:set2:1',
      ]
      patchKit?.(kit, member, ctx)
      return kit
    },
    hooks: {
      ...hooks,
      onBattleStart(api) {
        const gaze = cone(api, '23018')
        if (gaze)
          api.addBuff({
            key: 'er:gaze',
            stat: 'dmgBonus_ult',
            value: gaze[1] * Math.min(gaze[2], api.member.energyMax),
          })
        const day = cone(api, '21034')
        if (day)
          api.addBuff({
            key: 'er:day',
            stat: 'dmgBonus',
            value: day[0] * Math.min(day[1], api.member.energyMax),
          })
        jadeCone(api, true)
        hooks.onBattleStart?.(api)
      },
      onTurnStart(api) {
        const p = cone(api, '23041')
        if (p) api.gainEnergy(p[4], api.index, { regen: true })
        hooks.onTurnStart?.(api)
      },
      onAction(api) {
        hooks.onAction?.(api)
        actionGear(api)
      },
      onHit(api) {
        const result = hooks.onHit?.(api)
        if (api.hit.dmgType === 'fua') duke(api, api.hit.idx + 1)
        return result
      },
    },
  }
}
