// https://www.prydwen.gg/star-rail/characters/anaxa/
// https://anaxamains.com/ (primary target check)
// https://honkai-star-rail.fandom.com/wiki/Toughness/Data (10 + four 5s)
import { cone, erudition, eruditionCount } from './_erudition.js'
import { aimedPart } from '../bounces.js'
import { uniform } from '../random.js'
import { levelOf, skillBySlot } from './_util.js'

const elements = ['Physical', 'Fire', 'Ice', 'Thunder', 'Wind', 'Quantum', 'Imaginary']

function weaknesses(api, position) {
  const set = new Set(Object.keys(api.ctx.foes[position].weak))
  for (const b of api.enemy(position).debuffs) {
    if (b.stat?.startsWith('weak_') && !b.key.startsWith('anaxa:implant:')) set.add(b.stat.slice(5))
  }
  for (const el of Object.keys(api.custom.implants[position])) set.add(el)
  return set
}

function implant(api, position, fixed) {
  const pool = api.custom.implants[position]
  const weak = weaknesses(api, position)
  // Stable element order in place of a random draw. Prefer new weaknesses,
  // then refresh the oldest existing implant on that target.
  const available = elements.find((el) => !weak.has(el))
  const oldest = elements.filter((el) => pool[el]).sort((a, b) => pool[a] - pool[b])[0]
  const el = fixed ?? available ?? oldest ?? elements[0]
  const duration = api.skillOf('talent').params[1]
  pool[el] = api.enemy(position).turns + duration
  api.addDebuff({ key: 'anaxa:implant:' + el, stat: 'weak_' + el, value: 1, duration }, position)
}

function prepareHit(api, pos) {
  const n = weaknesses(api, pos).size
  const [bonus, , required] = api.skillOf('talent').params
  api.addBuff({ key: 'anaxa:a6', stat: 'defIgnore', value: 0.04 * n })
  if (n >= required) api.addBuff({ key: 'anaxa:disclosed', stat: 'dmgBonus', value: bonus })
  else api.removeBuff('anaxa:disclosed')
  const p = cone(api, '23041')
  if (
    p &&
    (api.enemy(pos).debuffs.some((d) => d.group === 'anaxa:sub') ||
      Object.keys(api.custom.implants[pos]).length)
  )
    api.addBuff({ key: 'anaxa:flames', stat: 'dmgBonus', value: p[2] })
  else api.removeBuff('anaxa:flames')
}

function resetFocus(api) {
  api.custom.sublimation = false
  if (api.custom.repeat) api.custom.retarget = true
}
function sublimate(api) {
  api.custom.sublimation = true
  for (const el of elements) {
    api.addDebuff({
      key: 'anaxa:sub:' + el,
      stat: 'weak_' + el,
      value: 1,
      group: 'anaxa:sub',
      duration: 1,
      scope: 'aoe',
    })
  }
}

// Distinct targets first, then round-robin for the remaining bounces.
// Cyrene's Ode adds up to three bounces, including on the free Skill.
function skillBars(n, count, mult, first = 0) {
  const bounce = (idx) =>
    aimedPart(
      { target: idx ? 'random' : 'single', idx, mult, scaling: 'atk', element: 'Wind', dmgType: 'skill' },
      (first + idx) % n,
      idx ? 15 : 30,
    )
  const parts = Array.from({ length: count }, (_, idx) => bounce(idx))
  const main = parts.reduce((sum, p) => sum + (p.main ?? 0), 0)
  for (let k = 0; k < 3; k++) {
    parts.push((api) => (k < (api.custom.ode?.[0] ?? 0) ? bounce(count + k) : {}))
  }
  return { parts, main }
}

export const override = erudition({
  patchKit(kit, member, ctx) {
    skillBySlot(kit, 'basic').energyGain += 10
    const skill = skillBySlot(kit, 'skill')
    const [mult, extra] = skill.params[levelOf(kit, member, skill) - 1]
    kit.energyPerHit = skill.energyGain
    skill.energyGain *= 1 + extra
    skill.hits = Array.from({ length: 1 + extra }, (_, idx) => ({
      param: 0,
      target: idx ? 'random' : 'single',
    }))
    skill.toughness = skillBars(ctx?.enemyCount ?? 1, 1 + extra, mult)
  },
  hooks: {
    onBattleStart(api) {
      const c = api.custom
      c.implants = Array.from({ length: api.ctx.enemyCount }, () => ({}))
      const dual = eruditionCount(api) >= 2
      if (!dual || api.eidolon >= 6) api.addBuff({ key: 'anaxa:a4:cd', stat: 'critDmg', value: 1.4 })
      if (dual || api.eidolon >= 6) api.addBuff({ key: 'anaxa:a4:dmg', stat: 'dmgBonus', value: 0.5 }, 'team')
      if (api.eidolon >= 2) {
        for (let j = 0; j < c.implants.length; j++) implant(api, j)
        api.addDebuff({ key: 'anaxa:e2', stat: 'resShred', value: 0.2, persist: true })
      }
      if (api.ctx.opts.techniques) {
        const attacker = api.ctx.members[api.ctx.openingActor] ?? api.ctx.members[0]
        for (let j = 0; j < c.implants.length; j++) implant(api, j, attacker.element)
      }
    },
    onRefocus: resetFocus,
    onReinforcement(api) {
      api.custom.implants[api.position] = {}
      if (!api.position) resetFocus(api)
      if (api.eidolon >= 2) implant(api, api.position)
    },
    onOde(api, p) {
      api.custom.ode = p
      api.gainSP(p[3])
      api.advance(1)
    },
    onTurnStart(api) {
      if (api.custom.knowledge) {
        api.custom.knowledge = false
        delete api.custom.ode
        api.removeBuff('anaxa:ode:atk', 'team')
        api.removeBuff('anaxa:ode:skill', 'team')
      }
      const required = api.skillOf('talent').params[2]
      if (api.custom.implants.every((_, j) => weaknesses(api, j).size < required))
        api.gainEnergy(30, api.index, { regen: true })
    },
    onTargetTurn(api) {
      // The state blocks actions during its lifetime. It expires at the start
      // of this enemy turn, before that turn's attack.
      for (const position of api.positions) {
        const enemy = api.enemy(position)
        if (enemy.debuffs.some((b) => b.group === 'anaxa:sub')) {
          for (const el of elements) api.removeBuff('anaxa:sub:' + el, 'enemy', position)
          if (!position) api.custom.sublimation = false
        }
        const pool = api.custom.implants[position]
        for (const [el, expiry] of Object.entries(pool)) if (expiry <= enemy.turns) delete pool[el]
      }
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult') sublimate(api)
        const ode = api.custom.ode
        if (ode && !api.custom.knowledge && ['basic', 'skill'].includes(slot)) {
          api.custom.knowledge = true
          for (const m of api.ctx.members) {
            if (m.ch.path !== 'Mage') continue
            api.addBuff({ key: 'anaxa:ode:atk', stat: 'atkPct', value: ode[2] }, m.idx)
            api.addBuff({ key: 'anaxa:ode:skill', stat: 'dmgBonus_skill', value: ode[1] }, m.idx)
          }
        }
        api.custom.repeat =
          !api.skill.bonus &&
          ['skill', 'basic'].includes(slot) &&
          weaknesses(api, 0).size >= api.skillOf('talent').params[2]
        if (slot === 'skill') {
          api.addBuff({ key: 'anaxa:skill', stat: 'dmgBonus_skill', value: params[2] * api.ctx.enemyCount })
          // At least five bounces with distinct recipients before repeats.
          if (api.eidolon >= 1)
            api.addDebuff({ key: 'anaxa:e1', stat: 'defShred', value: 0.16, duration: 2, scope: 'aoe' })
          if (api.eidolon >= 4)
            api.addBuff({ key: 'anaxa:e4', stat: 'atkPct', value: 0.3, maxStacks: 2, duration: 2 })
        }
        prepareHit(api, api.skill.firstTarget ?? 0)
        return
      }
      if (slot === 'skill' && api.custom.ode) {
        api.gainEnergy(api.custom.ode[0] * api.member.ch.energyPerHit, api.index, { regen: true })
      }
      if (slot === 'skill' && api.eidolon >= 1 && !api.custom.refunded) {
        api.custom.refunded = true
        api.gainSP(1)
      }
      for (const key of ['anaxa:a6', 'anaxa:disclosed', 'anaxa:flames', 'anaxa:skill']) api.removeBuff(key)
    },
    onHit(api) {
      const { hit, result } = api
      if (!['basic', 'skill', 'ult'].includes(hit.dmgType)) return
      const n = api.ctx.enemyCount
      if (hit.dmgType === 'ult') {
        for (let j = 0; j < n; j++) implant(api, j)
      } else {
        const position = hit.position ?? hit.idx % n
        implant(api, position)
        if (hit.dmgType === 'skill' && hit.idx < 4 + (api.custom.ode?.[0] ?? 0))
          prepareHit(api, (position + 1) % n)
      }
      if (api.eidolon >= 6) {
        result.factors.final *= 1.3
        return result.total * 1.3
      }
    },
    onAttackResolved(api) {
      if (api.actor !== api.index || !api.custom.repeat) return
      api.custom.repeat = false
      const skill = { ...api.skillOf('skill'), bonus: true, spCost: 0 }
      const n = api.ctx.enemyCount
      if (api.custom.retarget && api.state.rng && n > 1) {
        skill.firstTarget = Math.floor(uniform(api.state, 'anaxa:replacement') * n)
        skill.toughness = skillBars(n, skill.hits.length, skill.params[0], skill.firstTarget)
      }
      delete api.custom.retarget
      api.cast(skill, { code: 'E+', noSP: true })
    },
  },
})
