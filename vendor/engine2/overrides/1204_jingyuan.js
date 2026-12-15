// https://www.prydwen.gg/star-rail/characters/jing-yuan/
// Lightning-Lord is a separate action-bar entity. His bounces form one
// follow-up attack for Robin, Numby and other attack-triggered effects.
import { incapacitated } from '../enemy-effects.js'
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { pickParams, relicBonuses } from '../effects.js'
import { drawTarget, bouncePool } from '../bounces.js'
import { formation, splashWeights } from '../targets.js'

import { affinity } from '../../../shared/affinitive.js'

const [, exDmg, exSkill, exUlt, exDuration, exCap] = affinity(1204).params
function enhance(api) {
  if (api.member.member.affinitive)
    api.addBuff({ key: 'jy:ex1', stat: 'dmgBonus', value: exDmg, duration: exDuration })
}

export const lightningLord = 'jy:lord'

// A bounce chooses one of n positions uniformly. Edge targets have one
// neighbour, interior targets have two. Track the distribution of capped
// Duke stacks, and the expected number of E6 marks from earlier bounces.
// Each target hit gains a stack before damage (Fribbels, JingYuan.ts).
function bounceTable(sizes) {
  let duke = [1]
  let [none, one, two] = [1, 0, 0]
  return sizes.map((n) => {
    const p = 1 / n
    const count = (2 * (n - 1)) / n
    let primary = 0,
      adjacent = 0,
      retained = 0
    const next = Array(9).fill(0)
    for (let before = 0; before < duke.length; before++) {
      const chance = duke[before] * p
      if (!chance) continue
      for (let pos = 0; pos < n; pos++) {
        let stacks = before
        if (pos > 0) adjacent += chance * Math.min(8, ++stacks)
        primary += chance * Math.min(8, ++stacks)
        if (pos + 1 < n) adjacent += chance * Math.min(8, ++stacks)
        next[Math.min(8, stacks)] += chance
        retained += chance * Math.min(8, stacks)
      }
    }
    duke = next
    const marks = 3 - 3 * none - 2 * one - two
    two = two * (1 - p) + one * p
    one = one * (1 - p) + none * p
    none *= 1 - p
    return { primary, adjacent: adjacent / (count || 1), retained, marks }
  })
}
const bounces = [1, 2, 3, 4, 5].map((n) => bounceTable(Array(10 + exCap).fill(n)))

function setSegment(api, index, part) {
  const row = bounces[api.ctx.enemyCount - 1][index]
  if (api.member.ch.duke) {
    api.addBuff({ key: 'jy:duke', stat: 'atkPct', value: 0.06 * row[part], duration: 3 })
  }
  if (api.eidolon >= 6 && part === 'primary') {
    api.addBuff({ key: 'jy:e6', stat: 'vuln_fua', value: 0.12 * row.marks })
  }
}

function sampledLord(api, count, mult, splash, toughness) {
  const line = formation(api.ctx.enemyCount)
  const hits = []
  const parts = []
  const marks = line.map(() => 0)
  for (let j = 0; j < count; j++) {
    const p = drawTarget(api.state, api.ctx, api.member.charId)
    const center = line.indexOf(p)
    // Resolve left-to-right within one bounce, then spend the primary's
    // toughness. Off-target damage never takes that target's bar.
    for (const position of line.slice(Math.max(0, center - 1), center + 2)) {
      const direct = position === p
      const hit = {
        position,
        target: direct ? 'random' : 'adjacent',
        scaling: 'atk',
        dmgType: 'fua',
        element: 'Thunder',
        mult: direct ? mult : mult * splash,
      }
      hits.push(hit)
      const duke = Math.min(8, hits.length)
      const vulnerability = 0.12 * marks[position]
      const amount = position === line[Math.min(center + 1, line.length - 1)] ? toughness : 0
      parts.push((owner) => {
        if (owner.member.ch.duke)
          owner.addBuff({ key: 'jy:duke', stat: 'atkPct', value: 0.06 * duke, duration: 3 })
        if (owner.eidolon >= 6) owner.addBuff({ key: 'jy:e6', stat: 'vuln_fua', value: vulnerability })
        return { hits: [hit], position: p, ...(p ? { other: amount } : { main: amount }) }
      })
    }
    marks[p] = Math.min(3, marks[p] + 1)
  }
  return { hits, toughness: { parts } }
}

// In a finite line, choose a fresh centre for every impact. The two
// neighbours are resolved against the living line as it was at the start
// of that impact. Duke stacks and E6 marks survive between impacts.
function finiteLord(api, count, mult, spill, toughness) {
  const history = []
  const marks = Array(api.ctx.enemyCount).fill(0)
  let stacks = 0
  const first = { target: 'random', scaling: 'atk', dmgType: 'fua', element: 'Thunder', mult }
  const parts = Array.from({ length: count }, () => (owner) => {
    const pool = bouncePool(owner.state, owner.ctx)
    const line = formation(owner.ctx.enemyCount).filter((p) => pool.includes(p))
    if (owner.state.rng) {
      const p = drawTarget(owner.state, owner.ctx, owner.member.charId)
      const middle = line.indexOf(p)
      const hits = line.slice(Math.max(0, middle - 1), middle + 2).map((position) => {
        const direct = position === p
        return {
          ...first,
          position,
          target: direct ? 'random' : 'adjacent',
          mult: direct ? mult : mult * spill,
          lordStacks: Math.min(++stacks, 8),
          lordMarks: marks[position],
        }
      })
      marks[p] = Math.min(3, marks[p] + 1)
      return { hits, position: p, ...(p ? { other: toughness } : { main: toughness }) }
    }
    const n = pool.length
    history.push(n)
    const row = bounceTable(history).at(-1)
    owner.custom.retained = row.retained
    if (n === 1)
      return {
        hits: [{ ...first, position: pool[0], lordStacks: row.primary, lordMarks: row.marks }],
        position: pool[0],
        ...(pool[0] ? { other: toughness } : { main: toughness }),
      }
    const hit = { ...first, positions: pool, count: 1 / n, lordStacks: row.primary, lordMarks: row.marks }
    const spread = pool.map((p) => (p === line[0] || p === line.at(-1) ? 1 : 2) / (2 * (n - 1)))
    const adjacent = {
      ...hit,
      target: 'adjacent',
      mult: (mult * spill * 2 * (n - 1)) / n,
      spread,
      lordStacks: row.adjacent,
    }
    return { positions: pool, random: toughness, hits: [hit, adjacent] }
  })
  return { hits: [{ ...first, count }], toughness: { parts }, finiteLord: true }
}

function summonAttack(api) {
  const talent = api.skillOf('talent')
  const [speed, mult, , initial, splash] = talent.params
  const count = api.custom.hits
  const n = api.ctx.enemyCount
  const spill = splash + (api.eidolon >= 1 ? 0.25 : 0)
  api.custom.hits = initial
  api.setTimerSpd(lightningLord, speed)
  const attack = {
    ...talent,
    slot: 'fua',
    name: 'Повелитель молний',
    count,
    energyGain: api.eidolon >= 4 ? count * 2 : 0,
  }
  if (api.ctx.enemyCfg.defeatAll) {
    api.cast({ ...attack, ...finiteLord(api, count, mult, spill, talent.toughness.main) }, { code: 'F' })
    return
  }
  if (api.state.rng) {
    api.cast({ ...attack, ...sampledLord(api, count, mult, spill, talent.toughness.main) }, { code: 'F' })
    return
  }
  const adjacent = n === 1 ? 0 : (2 * (n - 1)) / n / Math.min(2, n - 1)
  const spread = n > 1 ? splashWeights(n) : null
  const hits = []
  for (let index = 0; index < count; index++) {
    const hit = {
      index,
      last: index === count - 1,
      scaling: 'atk',
      dmgType: 'fua',
      element: 'Thunder',
      mult,
      target: 'random',
      lord: true,
    }
    hits.push(hit)
    if (n > 1)
      hits.push({
        ...hit,
        target: 'adjacent',
        spread,
        mult: mult * spill * adjacent,
      })
  }
  api.cast(
    {
      ...attack,
      hits,
      toughness: {
        random: talent.toughness.main * count,
        parts: Array.from({ length: count }, (_, i) => ({
          random: talent.toughness.main,
          hits: hits.filter((hit) => hit.index === i),
        })),
      },
    },
    { code: 'F' },
  )
}

export const override = {
  patchKit(kit, member) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) s.effects = []
    skillBySlot(kit, 'talent').hits = []
    kit.duke = relicBonuses(member.relics).some((r) => r.id === '115' && r.pieces === 4)
    member.disabledEffects = [...(member.disabledEffects || []), 'relic:115:set4:0', 'lc:23010:3']
    return kit
  },
  hooks: {
    onBattleStart(api) {
      enhance(api)
      api.gainEnergy(15, api.index, { regen: true })
      const [base, , , initial, , bonus] = api.skillOf('talent').params
      const extra = api.ctx.opts.techniques ? api.skillOf('technique').params[0] : 0
      api.custom.hits = initial + extra
      api.addTimer({ id: lightningLord, spd: base + extra * bonus, name: 'Повелитель молний' })
    },
    onTimer(api) {
      if (incapacitated(api.custom, api.unit)) return
      if (api.timer.id === lightningLord) summonAttack(api)
    },
    onAction(api) {
      const { slot, count, params } = api.skill
      if (slot === 'fua') {
        if (api.phase === 'before') {
          if (!api.state.rng && !api.skill.finiteLord) setSegment(api, 0, 'primary')
          if (count >= 6) api.addBuff({ key: 'jy:a2', stat: 'critDmg_fua', value: 0.25 })
          if (api.custom.somnus)
            api.addBuff({ key: 'jy:somnus', stat: 'dmgBonus_fua', value: api.custom.somnus })
        } else {
          if (api.skill.finiteLord) {
            if (!api.state.rng && api.member.ch.duke)
              api.addBuff({ key: 'jy:duke', stat: 'atkPct', value: 0.06 * api.custom.retained, duration: 3 })
            delete api.custom.retained
          } else if (!api.state.rng) setSegment(api, count - 1, 'retained')
          enhance(api)
          api.custom.somnus = 0
          for (const key of ['jy:a2', 'jy:somnus', 'jy:e6']) api.removeBuff(key)
          if (api.eidolon >= 2)
            for (const type of ['basic', 'skill', 'ult']) {
              api.addBuff({ key: 'jy:e2:' + type, stat: 'dmgBonus_' + type, value: 0.2, duration: 2 })
            }
        }
        return
      }
      if (api.phase !== 'after' || !['skill', 'ult'].includes(slot)) return
      if (slot === 'skill') api.addBuff({ key: 'jy:a6', stat: 'critRate', value: 0.1, duration: 2 })
      const cone = api.member.member.lightcone
      if (cone?.id === '23010')
        api.custom.somnus = pickParams(api.ctx.data.lightcones[cone.id].params, cone.superimposition)[2]
      const [base, , cap, initial, , bonus] = api.skillOf('talent').params
      const max = cap + (api.member.member.affinitive ? exCap : 0)
      const extra = api.getBuff('jy:ex1') ? (slot === 'skill' ? exSkill : exUlt) : 0
      api.custom.hits = Math.min(max, api.custom.hits + params[1] + extra)
      api.setTimerSpd(lightningLord, base + (api.custom.hits - initial) * bonus)
      if (api.member.member.affinitive && api.custom.hits === max) api.advanceTimer(lightningLord, 1)
    },
    onBeforeHit(api) {
      if (api.hit.lordStacks == null) return
      if (api.member.ch.duke)
        api.addBuff({ key: 'jy:duke', stat: 'atkPct', value: 0.06 * api.hit.lordStacks, duration: 3 })
      if (api.eidolon >= 6) api.addBuff({ key: 'jy:e6', stat: 'vuln_fua', value: 0.12 * api.hit.lordMarks })
    },
    onHit(api) {
      if (!api.hit.lord) return
      const { index, target } = api.hit
      if (target === 'random' && api.ctx.enemyCount > 1) setSegment(api, index, 'adjacent')
      else if (!api.hit.last) setSegment(api, index + 1, 'primary')
    },
  },
}
