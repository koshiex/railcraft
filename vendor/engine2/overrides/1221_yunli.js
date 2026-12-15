// https://www.prydwen.gg/star-rail/characters/yunli/
// https://www.hoyolab.com/article/32718638
import { incapacitated } from '../enemy-effects.js'
import { dropEffects, skillBySlot } from './_util.js'
import { bouncePool, drawTarget } from '../bounces.js'
import { counterSkill } from '../targets.js'
import { party, restore } from './_memory.js'

// Opening Technique and missed Parry have no attacker. A prior counter
// may also have killed the attacker. Draw once for the entire blast.
function primary(api) {
  const p = api.attacker ?? (api.enemyActed && api.eidolon >= 6 ? 0 : undefined)
  if (p != null && api.enemy(p) && !api.enemy(p).defeat) return p
  return api.state.rng ? drawTarget(api.state, api.ctx, 'yunli:primary') : bouncePool(api.state, api.ctx)[0]
}

function strike(api, kind) {
  const c = api.custom
  const ultimate = kind !== 'counter'
  const opening = kind === 'opening'
  const cull = kind === 'cull' || opening
  const talent = api.skillOf('talent')
  const q = api.skillOf('ult')
  const p = ultimate ? q.params : talent.params
  const main = {
    target: 'single',
    scaling: 'atk',
    dmgType: ultimate ? 'ult' : 'fua',
    asFua: true,
    mult: p[0],
  }
  const hits = [main, { ...main, target: 'adjacent', mult: p[ultimate ? 5 : 1] }]
  if (cull) hits.push({ ...main, target: 'random', mult: p[6], count: p[3] + (api.eidolon >= 1 ? 3 : 0) })
  api.addBuff({ key: 'yunli:atk', stat: 'atkPct', value: 0.3, duration: 1 })
  if (ultimate) {
    c.parry = false
    if (!opening) c.upgrade = !cull
    if (!opening) api.addBuff({ key: 'yunli:parry', stat: 'critDmg_fua', value: p[1] })
    if (opening)
      api.addBuff({ key: 'yunli:tech', stat: 'dmgBonus', value: api.skillOf('technique').params[0] })
    if (api.eidolon >= 1) api.addBuff({ key: 'yunli:e1', stat: 'dmgBonus', value: 0.2 })
    if (api.eidolon >= 6) {
      api.addBuff({ key: 'yunli:e6', stat: 'critRate', value: 0.15 })
      api.addBuff({ key: 'yunli:pen', stat: 'resPen_Physical', value: 0.2 })
    }
  }
  const name = ultimate ? (cull ? 'Интуиция · истребление' : 'Интуиция · рассечение') : 'Контратака'
  // Both Intuit variants use SkillP01's bar. Only an ordinary counter
  // has ModifySPNew ×0.5. The initial Ult already paid out its own energy.
  const skill = counterSkill(
    api,
    {
      ...talent,
      slot: 'fua',
      name,
      hits,
      energyGain: talent.energyGain * (ultimate ? 1 : 0.5),
    },
    primary(api),
  )
  if (cull) {
    const { main, adjacent } = skill.toughness
    const parts = [0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.16].map((ratio) => ({
      ...skill.toughness,
      main: main * ratio,
      adjacent: adjacent * ratio,
      hits: skill.hits.slice(0, 2).map((h) => ({ ...h, mult: h.mult * ratio })),
    }))
    const bounce = skill.hits[2]
    parts.push({ random: main * 0.25 * bounce.count, hits: [bounce] })
    skill.toughness = { ...skill.toughness, parts }
  }
  api.cast(skill, { code: 'F' })
  for (const key of ['parry', 'tech', 'e1', 'e6', 'pen']) api.removeBuff('yunli:' + key)
  if (ultimate && api.eidolon >= 4)
    api.addBuff({ key: 'yunli:e4', stat: 'effectRes', value: 0.5, duration: 1 })
}
function timeout(api) {
  if (api.custom.parry)
    strike(api, api.custom.upgrade || (api.enemyActed && api.eidolon >= 6) ? 'cull' : 'slash')
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    const ult = skillBySlot(kit, 'ult')
    kit.ultCost = 120
    ult.hits = []
    ult.toughness = {}
    skillBySlot(kit, 'talent').hits = []
    return kit
  },
  hooks: {
    onBattleStart(api) {
      if (api.eidolon >= 2) api.addBuff({ key: 'yunli:e2', stat: 'defIgnore_fua', value: 0.2 })
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) strike(api, 'opening')
    },
    ultReady(api) {
      return !api.custom.parry && api.unit.energy >= api.skillOf('ult').params[7] - 1e-6
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'ult') api.custom.parry = true
      if (api.skill.slot === 'skill') {
        const self = party(api).find((t) => t.i === api.index && !t.kind)
        restore(api, self, api.stats().atk * api.skill.params[2] + api.skill.params[3])
      }
    },
    onEnemyAttack(api) {
      const struck = api.targets.includes(api.index)
      if (struck) api.gainEnergy(api.skillOf('talent').params[2], api.index, { regen: true })
      if (incapacitated(api.custom, api.unit)) return
      if (api.custom.parry && (struck || api.eidolon >= 6)) strike(api, 'cull')
      else if (struck) strike(api, 'counter')
    },
    onAnyTurnEnd: timeout,
    onEnemyTurnEnd: timeout,
  },
}
