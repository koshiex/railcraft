// https://hsr.keqingmains.com/the-herta/
// https://www.prydwen.gg/star-rail/characters/the-herta/
// The primary target is in the centre. A wave has 1–5 enemies,
// so the third expanding ring reaches all of them.
import { erudition, eruditionCount } from './_erudition.js'
import { attackPositions } from '../targets.js'
import { uniform } from '../random.js'
import { levelOf, skillBySlot } from './_util.js'

function interpret(api, index, count) {
  const c = api.custom
  c.interpretation[index] = Math.min(api.skillOf('talent').params[2], c.interpretation[index] + count)
  c.answer = Math.min(99, c.answer + count)
}

function highest(stacks, positions) {
  let k = positions[0]
  for (const j of positions) if (stacks[j] > stacks[k]) k = j
  return k
}

function elite(api, index) {
  return api.ctx.foes[index].cfg.elite !== false
}

function recipient(api, positions, channel) {
  const priority = positions.filter((p) => elite(api, p))
  const choices = priority.length ? priority : positions
  if (api.state.rng && choices.length > 1)
    return choices[Math.floor(uniform(api.state, 'theherta:' + channel) * choices.length)]
  return choices[0]
}

// Interpretation moves to a surviving enemy before replacements enter.
// Existing stacks do not generate Answer a second time.
function transfer(api) {
  const stacks = api.custom.interpretation
  const count = stacks[api.position]
  stacks[api.position] = 0
  const candidates = stacks.map((_, i) => i).filter((i) => !api.defeated.includes(i))
  if (!candidates.length) return
  const to = recipient(api, candidates, 'transfer')
  stacks[to] = Math.min(api.skillOf('talent').params[2], stacks[to] + count)
}

function prepare(api) {
  const c = api.custom
  const { slot, params } = api.skill
  if (slot === 'ult') {
    const amounts = c.interpretation.toSorted((a, b) => b - a)
    const order = amounts.map((_, p) => p).sort((a, b) => Number(elite(api, b)) - Number(elite(api, a)))
    for (const [i, p] of order.entries()) c.interpretation[p] = amounts[i]
    api.addBuff({ key: 'theherta:ult', stat: 'atkPct', value: params[3], duration: params[4] })
    const extra = api.eidolon >= 6 ? ([0, 4, 2.5][api.ctx.enemyCount] ?? 1.4) : 0
    c.ultMult = params[0] + c.answer * 0.01 + extra
  }
  if (slot === 'skill' || slot === 'enhancedSkill') interpret(api, 0, params[1])
  if (slot !== 'enhancedSkill') return
  c.inspiration = Math.max(0, c.inspiration - 1)
  const max = Math.max(...c.interpretation.slice(0, 3))
  c.stacks = c.interpretation[0] + (api.eidolon >= 1 ? 0.5 * max : 0)
  if (c.stacks >= 42) api.addBuff({ key: 'theherta:a2', stat: 'dmgBonus_skill', value: 0.5 })
}

export const override = erudition({
  patchKit(kit, member, ctx) {
    // Resolve the three rings in order, then the enhanced AoE. Use a
    // distinct final hit per target for the crit sampler. Toughness/Data
    // gives 5 points per hit (15 in the engine's original units).
    const n = ctx?.enemyCount ?? 1
    for (const slot of ['skill', 'enhancedSkill']) {
      const skill = skillBySlot(kit, slot)
      const p = skill.params[levelOf(kit, member, skill) - 1]
      skill.hits = ['single', 'single', 'adjacent', 'aoe'].map((target) => ({ target, param: 0 }))
      if (slot === 'enhancedSkill') {
        skill.hits.push({ target: 'single', param: 2, raw: 'primary' })
        if (n > 1) skill.hits.push({ target: 'random', param: 2, count: n - 1, raw: 'interpretation' })
      }
      const hits = skill.hits.map((h, idx) => ({
        ...h,
        idx,
        mult: p[h.param],
        scaling: 'atk',
        element: 'Ice',
        dmgType: 'skill',
      }))
      const parts = [
        { hits: hits.slice(0, 1), main: 15 },
        { hits: hits.slice(1, 3), main: 15, adjacent: 15 },
        { hits: hits.slice(3, 4), aoe: 15 },
      ]
      if (hits[5]) {
        hits[5].positions = Array.from({ length: n - 1 }, (_, j) => j + 1)
        hits[5].count = 1
      }
      if (slot === 'enhancedSkill') parts.push({ hits: hits.slice(4), aoe: 15 })
      skill.toughness = { ...skill.toughness, parts }
    }
    // Technique HP damage applies only in Simulated / Divergent Universe.
    skillBySlot(kit, 'technique').hits = []
  },
  hooks: {
    onBattleStart(api) {
      const c = api.custom
      const p = api.skillOf('talent').params
      c.dual = eruditionCount(api) >= 2
      c.inspiration = Number(api.eidolon >= 2)
      c.interpretation = Array(api.ctx.enemyCount).fill(0)
      c.answer = 0
      for (let j = 0; j < api.ctx.enemyCount; j++) interpret(api, j, p[3])
      interpret(
        api,
        recipient(
          api,
          c.interpretation.map((_, p) => p),
          'initial',
        ),
        p[5],
      )
      if (c.dual) api.addBuff({ key: 'theherta:a4', stat: 'critDmg', value: 0.8 }, 'team')
      if (api.ctx.opts.techniques)
        api.addBuff({ key: 'theherta:technique', stat: 'atkPct', value: 0.6, duration: 2 })
      if (api.eidolon >= 4)
        for (const m of api.ctx.members) {
          if (m.ch.path === 'Mage') api.addBuff({ key: 'theherta:e4', stat: 'spdPct', value: 0.12 }, m.idx)
        }
      if (api.eidolon >= 6) api.addBuff({ key: 'theherta:e6', stat: 'resPen_Ice', value: 0.2 })
    },
    onWaveStart(api) {
      interpret(
        api,
        recipient(
          api,
          api.custom.interpretation.map((_, p) => p),
          'initial',
        ),
        api.skillOf('talent').params[5],
      )
    },
    onDefeat: transfer,
    onReinforcement(api) {
      // Each new enemy starts with one stack. No new wave has started.
      interpret(api, api.position, api.skillOf('talent').params[3])
    },
    actions(api) {
      if (api.custom.inspiration > 0)
        return api.defaults.map((a) => (a.slot === 'skill' ? { slot: 'enhancedSkill', code: 'E+' } : a))
    },
    onAnyActionStart(api) {
      if (!api.isAttack) return
      for (const j of attackPositions(api)) interpret(api, j, 1)
    },
    onAction(api) {
      if (api.phase === 'before') {
        prepare(api)
        return
      }
      const c = api.custom
      const { slot, params } = api.skill
      if (slot === 'ult') {
        c.inspiration = Math.min(params[5], c.inspiration + params[2] + Number(api.eidolon >= 2))
        api.advance(1)
      }
      if (slot === 'enhancedSkill') {
        api.removeBuff('theherta:a2')
        if (api.eidolon >= 2) api.advance(0.35)
      }
    },
    onHit(api) {
      const { hit, result, custom: c } = api
      let mult
      if (hit.dmgType === 'ult') mult = c.ultMult
      else if (hit.raw === 'interpretation' || hit.raw === 'primary') {
        const [main, side] = api.skillOf('talent').params
        const stacks = c.stacks * (c.dual ? 2 : 1)
        mult = hit.mult + (hit.raw === 'primary' ? main : side) * stacks
      } else return
      const factor = mult / hit.mult
      result.factors.base *= factor
      return result.total * factor
    },
    onAnyAction(api) {
      if (!api.isAttack) return
      const positions = attackPositions(api)
      const c = api.custom
      api.gainEnergy(3 * Math.max(positions.length, c.dual ? 3 : 0))
      if (c.dual) {
        const top = highest(c.interpretation, positions)
        interpret(api, top, api.actorMember.ch.path === 'Mage' ? 3 : 1)
      }
      if (api.actor === api.index && api.skill.slot === 'enhancedSkill')
        c.interpretation[0] = api.eidolon >= 1 ? 15 : 1
    },
  },
})
