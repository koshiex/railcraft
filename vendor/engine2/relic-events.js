// Conditions are evaluated from battle events, not assumed at full stacks.
// https://www.prydwen.gg/star-rail/guides/relics/
// StarRailRes 03907e79, index_new/{ru,en}/relic_sets.json
import { relicBonuses } from './effects.js'
import { character, restore } from './health.js'

// These generic rows must be disabled, including on non-synergistic wearers.
// Character-specific handlers retain priority where hit order is known.
const handled = new Set([
  'relic:105:set4:0',
  'relic:106:set4:0',
  'relic:107:set4:1',
  'relic:113:set4:0',
  'relic:114:set4:0',
  'relic:115:set4:0',
  'relic:118:set4:0',
  'relic:121:set4:0',
  'relic:122:set4:2',
  'relic:123:set4:0',
  'relic:123:set4:1',
  'relic:125:set4:0',
  'relic:125:set4:1',
  'relic:126:set4:0',
  'relic:305:set2:1',
  'relic:313:set2:1',
  'relic:326:set2:1',
  'relic:127:set4:0',
  'relic:127:set4:1',
  'relic:130:set4:0',
  'relic:130:set4:1',
  'relic:323:set2:1',
  'relic:324:set2:1',
  'relic:328:set2:0',
  'relic:330:set2:1',
])
export function configureRelics(m, data) {
  const sets = relicBonuses(m.member.relics)
  m.guard = sets.some((r) => r.id === '106') ? data[106].set2.params[0] : 0
  const recluse = sets.find((r) => r.id === '128')
  m.shieldBonus = recluse
    ? data[128].set2.params[0] + (recluse.pieces === 4 ? data[128].set4.params[0] : 0)
    : 0
  m.cavern = sets.find((r) => r.pieces === 4)?.id
  if (m.cavern === '103') m.shieldBonus += data[103].set4.params[0]
  m.planar = sets.find((r) => r.pieces === 2 && Number(r.id) >= 300)?.id
  m.effects = m.effects.filter((e) => !handled.has(e.key))
}

const singleSkill = new Set([
  '1001',
  '1101',
  '1105',
  '1110',
  '1202',
  '1203',
  '1211',
  '1224',
  '1225',
  '1301',
  '1306',
  '1313',
  '1314',
  '1412',
  '1414',
  '1511',
])
const singleUltimate = new Set(['1202', '1215', '1313', '1503', '1512', '8009', '8010'])
// A Support tag alone does not imply a single target. In particular,
// team-wide ultimates proc Messenger but never Sacerdos.
export function allyCast(member, skill) {
  const id = member.charId
  if (skill.slot === 'skill' || skill.slot === 'enhancedSkill') {
    if (singleSkill.has(id)) return 'ally'
    if (['Support', 'Restore', 'Defence'].includes(skill.tag) && !['8003', '8004'].includes(id)) return 'team'
  }
  if (skill.slot === 'ult') {
    if (singleUltimate.has(id)) return 'ally'
    if (['Support', 'Restore', 'Defence'].includes(skill.tag)) return 'team'
  }
  return null
}

export function enterRelics(api) {
  const m = api.member
  if (m.planar === '330') {
    const [, threshold, value] = api.ctx.data.relicSets[330].set2.params
    if (api.stats().spd >= threshold) api.addBuff({ key: 'asc:team', stat: 'breakEffect', value }, 'team')
  }
  if (m.cavern === '130') {
    const spd = api.stats().spd
    if (spd >= 120) api.addBuff({ key: 'diviner:cr', stat: 'critRate', value: spd >= 160 ? 0.18 : 0.1 })
  }
  if (m.planar === '328' && !m.ch.fateSets && m.ultResource === 'energy' && m.energyMax > 200)
    api.addBuff({ key: 'orb:capacity', stat: 'dmgBonus', value: Math.min(0.32, (m.energyMax - 200) * 0.002) })
  if (api.member.planar === '305' && api.stats().critDmg >= 1.2)
    api.addBuff({ key: 'differentiator', stat: 'critRate', value: 0.6 })
}

// Elation participants update their own gear when the team's Punchline
// changes. Wearers from other paths still need a real trigger or threshold.
export function checkElationGear(api, opening = false) {
  const m = api.member
  if (m.ch.path === 'Elation') return
  if (m.planar === '329' && opening && api.stats().elation >= 0.4) api.advance(0.4)
  if (m.planar === '325') {
    const degree = api.stats().elation
    const bonus = degree >= 0.8 ? 0.32 : degree >= 0.4 ? 0.2 : 0
    if (bonus > (api.custom.relicElationCrit || 0)) {
      api.custom.relicElationCrit = bonus
      api.addBuff({ key: 'elation:325', stat: 'critDmg', value: bonus })
    }
  }
}

export function resetDuke(api) {
  if (api.member.cavern !== '115' || api.member.ch.duke) return
  api.custom.duke = 0
  api.removeBuff('duke')
}

// Hit weight references for Numby, Moze and Feixiao (broken target variant)
// https://github.com/fribbels/hsr-optimizer/tree/098033cd2f4337ee40b3df0c2905d58074560187/src/lib/conditionals/character
const numby = Array(7).fill(1 / 7)
const windfall = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.3]
const prey = [0.08, 0.08, 0.08, 0.08, 0.08, 0.6]
function distribution(api, h) {
  switch (api.member.charId) {
    case '1112':
      if (h.dmgType !== 'basic') return api.custom.windfall ? windfall : numby
      break
    case '1223':
      if (h.dmgType === 'fua') return prey
      break
    case '1220':
      if (h.dmgType === 'ult' && h.idx < 6 && (api.state.enemy.broken || api.ctx.enemyCfg.alwaysBroken))
        return [0.1, 0.9]
      break
  }
}

// A grouped segment has one linear ATK coefficient. Use the hit-weighted
// stack count inside it, then retain the actual final count for later skills.
// Individual crit rolls sample the ATK-adjusted shares of that same damage.
export function followUpHit(api, h, targets) {
  const weights = distribution(api, h)
  if (api.member.cavern !== '115' || api.member.ch.duke || !targets || !h.mult) return { weights }
  const count = Math.max(1, Math.round(targets * (h.count || 1)))
  const shares = weights || Array(count).fill(1 / count)
  const step = 0.06 * api.member.panel._base.atk
  let stack = api.custom.duke || 0
  const before = api.stats().atk - step * stack
  let average = 0
  const portions = shares.map((w) => {
    stack = Math.min(8, stack + 1)
    average += w * stack
    return w * (before + step * stack)
  })
  const boost = (n) =>
    api.addBuff({
      key: 'duke',
      stat: 'atkPct',
      value: 0.06 * n,
      duration: 3,
      label: 'Сжигающий дотла герцог',
    })
  boost(average)
  api.custom.duke = stack
  return {
    weights:
      h.scaling === 'atk' && shares.length > 1 ? portions.map((v) => v / (before + step * average)) : weights,
    finish: average === stack ? null : () => boost(stack),
  }
}

export function turnRelics(api) {
  if (api.member.planar === '324') api.custom.turnSP = 0
  if (api.member.cavern !== '106' || (api.custom.hpRatio ?? 1) > 0.5) return
  const t = character(api)
  restore(api, t, t.max * 0.08)
  api.addBuff({ stat: 'energyFlat', value: 5 })
}

export function spentRelics(api, amount) {
  if (api.member.ch.fateSets || !api.unit.inTurn) return
  const before = api.custom.turnSP || 0
  api.custom.turnSP = before + amount
  if (before < 3 && api.custom.turnSP >= 3)
    api.addBuff({ key: 'tengoku', stat: 'critDmg', value: 0.32, duration: 3 })
}

export function spriteSpeed(api) {
  if (api.member.planar !== '323') return
  const active = api.ctx.members.some((m) => m.planar === '323' && api.state.custom[m.charId]?.sprite)
  if (active) api.addBuff({ key: 'sprite:spd', stat: 'spdPct', value: 0.08 }, 'team')
  else api.removeBuff('sprite:spd', 'team')
}

export function champion(api) {
  if (api.member.cavern === '105') api.addBuff({ key: 'champion', stat: 'atkPct', value: 0.05, maxStacks: 5 })
}
export function castRelics(api, skill) {
  const { member: m } = api
  if (m.cavern === '127' && ['basic', 'skill', 'enhancedBasic', 'enhancedSkill'].includes(skill.slot)) {
    api.removeBuff('deliverer:hp')
    api.removeBuff('deliverer:dmg:' + api.index, 'team')
  }
  if (m.cavern === '130' && skill.slot === 'elation' && !api.shared.diviner) {
    api.shared.diviner = true
    api.addBuff({ key: 'diviner:team', stat: 'elation', value: 0.1 }, 'team')
  }
  const ult = skill.slot === 'ult'
  const target = allyCast(m, skill)
  if (target) {
    if (target === 'ally' && m.cavern === '133' && m.ch.path !== 'Elation' && api.index !== m.allyTarget) {
      api.addBuff(
        { key: 'elation:133:' + api.index, stat: 'elation', value: 0.16, duration: 3 },
        m.allyTarget,
      )
      const ally = api.forUnit(m.allyTarget)
      checkElationGear(ally)
      ally.member.hooks.refreshRelics?.(ally)
    }
    if (ult && m.cavern === '114')
      api.addBuff({ key: 'messenger', stat: 'spdPct', value: 0.12, duration: 1 }, 'team')
    if (ult && m.cavern === '118')
      api.addBuff({ key: 'watchmaker', stat: 'breakEffect', value: 0.3, duration: 2 }, 'team')
    if (target === 'ally' && m.cavern === '121' && !m.ch.sacerdos) {
      api.addBuff({ key: 'sacerdos', stat: 'critDmg', value: 0.18, maxStacks: 2, duration: 2 }, m.allyTarget)
    }
    for (const other of api.ctx.members) {
      if (other === m || other.cavern !== '126' || other.ch.fateSets) continue
      if (target !== 'team' && other.idx !== m.allyTarget) continue
      const c = api.forUnit(other.idx).custom
      c.assistance = Math.min(2, (c.assistance ?? 0) + 1)
    }
  }
  if (ult && m.cavern === '126' && api.custom.assistance === 2) {
    api.custom.assistance = 0
    api.addBuff({ key: 'waves:atk', stat: 'atkPct', value: 0.48, duration: 1 })
  }
}

export function afterRelics(api, skill, attack) {
  const m = api.member
  if (
    m.cavern === '127' &&
    api.custom.sprite &&
    ['basic', 'skill', 'enhancedBasic', 'enhancedSkill'].includes(skill.slot)
  ) {
    api.addBuff({ key: 'deliverer:hp', stat: 'hpPct', value: 0.24 })
    api.addBuff({ key: 'deliverer:dmg:' + api.index, stat: 'dmgBonus', value: 0.15 }, 'team')
  }
  if (attack) {
    champion(api)
    if (m.planar === '305') api.removeBuff('differentiator')
    if (m.cavern === '107') api.removeBuff('lavawalker')
  }
  if (m.cavern === '107' && skill.slot === 'ult')
    api.addBuff({ key: 'lavawalker', stat: 'dmgBonus_Fire', value: 0.12 })
  if (m.cavern === '122' && !m.ch.scholar && !m.ch.fateSets) {
    if (skill.slot === 'ult') api.addBuff({ key: 'scholar:next', stat: 'dmgBonus_skill', value: 0.25 })
    else if (['skill', 'enhancedSkill'].includes(skill.slot)) api.removeBuff('scholar:next')
  }
}
