// https://hsr.keqingmains.com/acheron/
// Single-target skills focus position zero. The initial Knots can
// start on a different enemy.
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { uniform } from '../random.js'
import { debuffed } from '../equipment.js'

import { attackPositions } from '../targets.js'
import { livingBounce } from '../bounces.js'
import { affinity } from '../../../shared/affinitive.js'

const ex = affinity(1308)
const [areaRatio, dreams, limit, bounceRatio] = ex.params
const marked = Symbol('marked target')
// Avatar_Acheron_00_ExRank01_Insert_Phase02: as an attack, this is a
// follow-up. As damage it also counts as Ultimate. Only AoE takes toughness.
function extraAttack(api) {
  const area = {
    target: 'aoe',
    scaling: 'atk',
    dmgType: 'ult',
    asFua: true,
    element: 'Thunder',
    mult: areaRatio,
  }
  const bounce = { ...area, target: 'random', mult: bounceRatio }
  const parts = [
    { aoe: ex.stance, hits: [area] },
    ...Array.from({ length: ex.bounces }, () => (owner) => livingBounce(owner, bounce, 0)),
  ]
  api.cast(
    {
      ...api.skillOf('talent'),
      id: 'ach:ex1',
      name: 'Судьбоносный Эйдолон',
      slot: 'fua',
      energyGain: 0,
      hits: [area, { ...bounce, count: ex.bounces }],
      toughness: { aoe: ex.stance, parts },
    },
    { code: 'F', noSP: true },
  )
}
function mostKnots(c) {
  return c.knots.indexOf(Math.max(...c.knots))
}

// Calculate the destination once for a simultaneous defeat. A complete
// wipe carries the Knots to a single enemy in the incoming formation.
// https://news.17173.com/z/xqtd/content/03282024/185329628.shtml
function transferKnots(api) {
  const c = api.custom
  if (c.dreamTurns) delete c.dreamTurns[api.position]
  if (api.position !== api.defeated[0]) return
  let moved = 0
  let recipient = -1
  for (const [p, count] of c.knots.entries()) {
    if (api.defeated.includes(p)) {
      moved += count
      c.knots[p] = 0
    } else if (recipient < 0 || count > c.knots[recipient]) recipient = p
  }
  if (!moved) return
  if (recipient < 0) {
    recipient =
      api.state.rng && !api.ctx.enemyCfg.defeatAll && c.knots.length > 1
        ? Math.floor(uniform(api.state, 'acheron:carry') * c.knots.length)
        : 0
  }
  c.knots[recipient] += moved
}

// Most combat modifiers refer to the primary target. For simultaneous
// debuff rolls retain the actual recipients on this action only, including
// when the primary resisted and a secondary target was the only success.
const affected = Symbol('Knot candidates')
export function recordDebuff(api, position, entry = api.entry) {
  api.markDebuff()
  if (!entry || !api.state.rng || !api.state.custom[1308]) return
  const positions = (entry[affected] ??= new Set())
  positions.add(position)
}

function dreamForAction(api) {
  const c = api.state.custom[1308]
  const positions = api.entry?.[affected]
  if (positions?.size) {
    let best
    for (const i of positions) {
      if (best == null || c.knots[i] > c.knots[best]) best = i
    }
    gainDream(api, best)
    return
  }
  const multi = api.skill.hits.some((h) => h.target === 'aoe' || h.target === 'adjacent')
  gainDream(api, multi ? undefined : 0)
}

// Remember one Slashed Dream per enemy action even if the clocks diverge.
export function gainEnemyDream(api, position) {
  const c = api.state.custom[1308]
  if (!c) return
  // A two-action boss advances DoT clocks once. The second skill can
  // still apply a fresh Trend Burn and grant another Slashed Dream.
  const action = api.enemy(position).turns * 2 + Number(!!api.entry?.extraAction)
  c.dreamTurns ??= []
  if (c.dreamTurns[position] === action) return
  c.dreamTurns[position] = action
  gainDream(api, position)
}

export function gainDream(api, position) {
  const i = api.findMember('1308')
  if (i < 0) return
  const c = api.state.custom['1308']
  if (c.inUlt) return
  if (c.dreams === 9) {
    c.overflow = Math.min(3, c.overflow + 1)
  } else {
    c.knots[position ?? mostKnots(c)]++
    api.setEnergy(++c.dreams, i)
  }
}

function resetDreams(api, value) {
  const c = api.custom
  c.knots = Array(api.ctx.enemyCount).fill(0)
  const position =
    api.state.rng && value && api.ctx.enemyCount > 1
      ? Math.floor(uniform(api.state, 'acheron:knots') * api.ctx.enemyCount)
      : 0
  c.knots[position] = c.dreams = value
  c.overflow = 0
  api.setEnergy(value)
}

function beginAttack(api, slot) {
  if (slot === 'ult') {
    api.custom.inUlt = true
    api.addDebuff({ key: 'ach:res', stat: 'resShred', value: api.skillOf('talent').params[1] })
  }
  if (slot === 'ult' || slot === 'technique' || api.eidolon >= 6) {
    api.addBuff({ key: 'ach:ignore', stat: 'ignoreWeakness', value: 1 })
  }
  const cone = api.member.member.lightcone
  if (cone?.id === '23024') {
    const [, dmg, ult] = api.ctx.data.lightcones[cone.id].params[(cone.superimposition || 1) - 1]
    api.addDebuff({ key: 'ach:mirage', stat: 'mirageFizzle', value: 1, duration: 1, label: 'Мираж' })
    api.addBuff({ key: 'ach:shore', stat: 'dmgBonus', value: dmg })
    api.addBuff({ key: 'ach:shoreUlt', stat: 'dmgBonus_ult', value: ult })
  }
  if (api.eidolon >= 1 && debuffed(api)) api.addBuff({ key: 'ach:e1', stat: 'critRate', value: 0.18 })
}

export const override = {
  name: 'Acheron',
  patchKit(kit, member) {
    clearTraces(kit)
    clearEidolons(kit, [1])
    skillBySlot(kit, 'talent').effects = []
    const technique = skillBySlot(kit, 'technique')
    technique.toughness = { aoe: 60 }
    technique.hits[0].dmgType = 'technique'
    if (member.eidolon >= 6) {
      for (const slot of ['basic', 'skill']) {
        for (const hit of skillBySlot(kit, slot).hits) hit.dmgType = 'ult'
      }
      // E6 changes damage classification without changing SP or the action slot.
      kit.eidolons.find((e) => e.rank === 6).effects[0].stat = 'resPen_ult'
    }
    const ult = skillBySlot(kit, 'ult')
    // Skills 130814–17: 3 × (5 single + 5 AoE), then 5 AoE. The
    // generated data uses three internal units per visible toughness point.
    ult.toughness = { main: 45, aoe: 60 }
    ult.hits = []
    for (let i = 0; i < 3; i++) {
      ult.hits.push({ param: 0, target: 'single' }, { param: 4, target: 'aoe' })
    }
    ult.hits.push({ param: 2, target: 'aoe' }, { multiplier: 0.25, count: 6, target: 'random' })
    return kit
  },
  hooks: {
    onBattleStart(api) {
      resetDreams(api, 5)
      // E4 is a permanent vulnerability on every entrant.
      const vulnerable = api.enemy().debuffs.find((d) => d.key === '1308:e4:0')
      if (vulnerable) vulnerable.persist = true
      const others = api.ctx.members.filter((m) => m.idx !== api.index && m.ch.path === 'Warlock').length
      api.custom.abyss = others === 0 ? 1 : others >= 2 || api.eidolon >= 2 ? 1.6 : 1.15
    },
    onWaveStart(api) {
      const c = api.custom
      const carried = c.knots.reduce((sum, n) => sum + n, 0)
      c.knots = Array(api.ctx.enemyCount).fill(0)
      const recipient =
        api.state.rng && carried && c.knots.length > 1
          ? Math.floor(uniform(api.state, 'acheron:carry') * c.knots.length)
          : 0
      c.knots[recipient] = carried
    },
    onWaveReady(api) {
      if (api.ctx.openingActor !== api.index) return
      api.custom.overflow = Math.max(1, api.custom.overflow)
      api.cast('technique', { code: 'T', noSP: true })
    },
    onDefeat: transferKnots,
    onBattleReady(api) {
      if (api.ctx.openingActor !== api.index) return
      api.custom.overflow = 1
      api.cast('technique', { code: 'T', noSP: true })
    },
    onTurnStart(api) {
      if (api.member.member.affinitive) api.custom.exUsed = 0
      if (api.eidolon >= 2) gainDream(api)
    },
    ultReady(api) {
      return api.custom.dreams === 9 && !api.custom.inUlt
    },
    onDebuffsResolved(api) {
      // One trigger per ability, even on a multi-hit, multi-debuff break.
      if (api.debuffApplied && !(api.index === api.actor && api.skill.slot === 'ult')) dreamForAction(api)
      if (
        !api.member.member.affinitive ||
        !api.isAttack ||
        api.actor === api.index ||
        (api.custom.exUsed || 0) >= limit
      )
        return
      // Capture the recipients before a defeated target transfers its Knots.
      if (attackPositions(api).some((p) => api.custom.knots[p] > 0)) api.entry[marked] = true
    },
    onAttackResolved(api) {
      if (!api.entry[marked] || (api.custom.exUsed || 0) >= limit) return
      api.custom.exUsed = (api.custom.exUsed || 0) + 1
      extraAttack(api)
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'before') return beginAttack(api, slot)
      for (const key of ['ach:ignore', 'ach:e1', 'ach:shore', 'ach:shoreUlt']) api.removeBuff(key)
      if (slot === 'skill') gainDream(api, 0)
      if (slot === 'fua') for (let k = 0; k < dreams; k++) gainDream(api)
      if (slot === 'ult') {
        api.removeBuff('ach:res', 'enemy')
        api.custom.inUlt = false
        resetDreams(api, api.custom.overflow)
      }
    },
    onHit(api) {
      const c = api.custom
      const h = api.hit
      if (!['basic', 'skill', 'ult'].includes(h.dmgType)) return
      let multiplier = c.abyss
      if (c.inUlt && h.idx < 6 && h.target === 'aoe') {
        const position = mostKnots(c)
        const removed = Math.min(3, c.knots[position])
        c.knots[position] -= removed
        const p = api.skillOf('ult').params
        multiplier *= removed ? Math.min(p[4], p[1] * (1 + removed)) / p[4] : 0
        // Thunder Core is retained for subsequent hits and turns. Assume the
        // 30% stack begins after that Rainblade's single + area pair.
        if (removed)
          api.addBuff({
            key: 'ach:core',
            label: 'Громовое ядро',
            stat: 'dmgBonus',
            value: 0.3,
            maxStacks: 3,
            duration: 3,
          })
      }
      // The Abyss scales original damage separately from additive DMG bonuses.
      if (api.result.factors) api.result.factors.base *= multiplier
      return api.result.total * multiplier
    },
  },
}
