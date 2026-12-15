// https://hsr.keqingmains.com/cyrene/
// https://www.prydwen.gg/star-rail/characters/cyrene
// https://www.hoyolab.com/article/42179395
import { hookApi } from '../sim.js'
import { cleanse } from '../enemy-effects.js'
import { skillBySlot } from './_util.js'
import { cone, thisLove, endThisLove, mirrorDamage, memoAction, prepare, summon } from './_memory.js'

const heirs = {
  8007: 13,
  8008: 13,
  1402: 14,
  1403: 15,
  1404: 16,
  1407: 17,
  1405: 18,
  1409: 19,
  1406: 20,
  1408: 21,
  1410: 22,
  1412: 23,
  1413: 24,
  1414: 25,
}
const priorities = [
  '1408',
  '1413',
  '1407',
  '1402',
  '1404',
  '1405',
  '8007',
  '8008',
  '1412',
  '1403',
  '1410',
  '1406',
  '1414',
  '1409',
]

function future(api) {
  api.custom.spent = {}
}

function recollect(api, amount) {
  api.gainEnergy(amount)
  // MDF_FirstTimeMax dispels all debuffs at the first Ultimate threshold,
  // even when the last point came from an ally acting on the enemy turn.
  if (api.custom.firstMax || api.custom.sprite || api.unit.energy < api.skillOf('ult').params[1]) return
  api.custom.firstMax = true
  while (cleanse(api)) {
    // Each call removes one debuff, including crowd control.
  }
}

function zone(api) {
  const [value, turns] = api.skillOf('skill').params
  const duration = api.custom.sprite ? null : turns
  api.addBuff({ key: 'cy:zone', stat: 'trueRatio', value, duration, tickOnCaster: true })
}

function speed(api) {
  const spd = api.stats().spd
  if (spd >= 180) {
    api.addBuff({ key: 'cy:team', stat: 'dmgBonus', value: 0.2 }, 'team')
    api.addBuff({ key: 'cy:ice', stat: 'resPen_Ice', value: 0.02 * Math.min(60, Math.floor(spd - 180)) })
  } else {
    api.removeBuff('cy:team', 'team')
    api.removeBuff('cy:ice')
  }
}

function advanceTeam(api, pct) {
  for (const m of api.ctx.members) api.advance(pct, m.idx)
}

function activate(api) {
  const c = api.custom
  c.story = 1
  summon(api, 'demiurge', 1)
  api.addBuff({ key: 'cy:hp', stat: 'hpPct', value: api.member.ch.memory[3][0] })
  api.addBuff({ key: 'cy:crit', stat: 'critRate', value: api.skillOf('ult').params[2] })
  zone(api)
  // Mem sees the missing normal energy (KQM, Trailblazer synergy).
  // Special resources do not emit energy events and keep their overflow.
  for (const m of api.ctx.members) {
    if (m.idx === api.index) continue
    const ally = hookApi(api.state, api.ctx, m.idx)
    let cost = m.energyMax
    if (m.charId === '1220') cost = 6
    if (m.charId === '1407') cost = 34000
    if (m.charId === '1408') cost = 12
    if (m.charId === '1511') cost = m.skills.ult.params[0]
    if (m.charId === '1308') {
      cost = 9
      ally.custom.knots[0] += 9 - ally.custom.dreams
      ally.custom.dreams = 9
    }
    if (m.charId === '1506') {
      cost = m.skills.talent.params[0]
      ally.custom.hidden = Math.max(ally.custom.hidden, cost)
    }
    if (ally.unit.energy < cost) ally.gainEnergy(cost - ally.unit.energy)
  }
  if (api.eidolon >= 6) advanceTeam(api, 1)
}

function beforeMemo(api, attack) {
  const lc = cone(api, '23052')
  if (lc) thisLove(api, lc, attack)
  const dan = api.findMember('1414')
  if (dan >= 0) api.ctx.members[dan].hooks.onDemiurge?.(api.forUnit(dan), api.member.ch.memory[25])
  const hya = api.findMember('1409')
  if (hya >= 0) {
    const target = api.state.custom['1409']
    target.sky = 2
    target.tallyBonus = api.member.ch.memory[19][0]
  }
}

function minuet(api, story = false) {
  const c = api.custom
  beforeMemo(api, true)
  const hits = [{ target: 'aoe', mult: api.member.ch.memory[1][0] }]
  const count = Object.keys(c.contributors).length + (story && api.eidolon >= 1 ? 12 : 0)
  if (count) {
    const mult = api.member.ch.memory[26][0] + (api.eidolon >= 4 ? 0.06 * Math.min(24, c.dances) : 0)
    hits.push({ target: 'random', mult, count })
  }
  if (story && api.eidolon >= 1) api.gainEnergy(6)
  if (story && api.eidolon >= 6) {
    if (!c.encore) api.addDebuff({ key: 'cy:e6', stat: 'defShred', value: 0.2 })
    else advanceTeam(api, 0.24)
    c.encore = true
  }
  c.dances++
  memoAction(api, 'Демиург · Менуэт', hits, 0, [{ aoe: 30 }, { random: 5 * count }], 'minuet')
}

function recipient(api) {
  const c = api.custom
  const preferred = api.member.allyTarget
  const prioritiesHere = priorities.map((id) => api.findMember(id)).filter((i) => i !== -1)
  const candidates = [...prioritiesHere, ...api.ctx.members.map((m) => m.idx)]
  if (api.member.policy.buffTarget != null) candidates.unshift(preferred)
  for (const i of candidates) {
    if (i === api.index) continue
    const id = api.ctx.members[i].charId
    if (!heirs[id]) {
      if (!api.getBuff('cy:normal', i)) return i
    } else if (!c.blessed[id] || (id === '1402' && !api.getBuff('cy:love', i))) return i
  }
  // Once lasting buffs have been distributed, active Odes can be used
  // again. Prefer a ready Godslayer to merely advancing Mydei.
  for (const i of candidates) {
    const id = api.ctx.members[i].charId
    const ally = api.state.custom[id]
    if (
      (id === '1404' && ally.vendetta) ||
      (id === '1405' && !ally.ode) ||
      (id === '1414' && ally.bondmate != null && !ally.odeNow) ||
      (id === '1410' && !ally.current)
    )
      return i
  }
  return -1
}

function ode(api, index) {
  const m = api.ctx.members[index]
  const id = m.charId
  const number = heirs[id]
  const p = api.member.ch.memory[number || 2]
  const ally = hookApi(api.state, api.ctx, index)
  api.custom.blessed[id] = true
  beforeMemo(api, false)
  if (m.hooks.onOde) m.hooks.onOde(ally, p)
  if (!number) api.addBuff({ key: 'cy:normal', stat: 'dmgBonus', value: p[1], duration: p[2] }, index)
  if (number === 13) {
    api.addBuff({ key: 'cy:atk', stat: 'atk', value: api.stats().hp * p[0] }, index)
    api.addBuff({ key: 'cy:rate', stat: 'critRate', value: Math.min(1, api.stats().critRate) * p[1] }, index)
  }
  if (number === 15) {
    api.addBuff({ key: 'cy:tribbie', stat: 'defIgnore', value: p[1] }, index)
    ally.custom.extra = p[0]
  }
  if (number === 17) ally.custom.ode = p
  if (number === 19) ally.gainEnergy(p[1])
  if (number === 20) {
    api.addBuff({ key: 'cy:cipher', stat: 'dmgBonus', value: p[0] }, index)
    api.addDebuff({ key: 'cy:patron', stat: 'defShred', value: p[1] })
  }
  if (number === 22) {
    api.addBuff({ key: 'cy:hysilens', stat: 'dmgBonus', value: p[0] }, index)
    ally.custom.ode = p
    ally.custom.current = true
  }
  memoAction(api, 'Демиург · Ода', [], 0, {}, 'ode')
}

export const override = {
  patchKit(kit, member) {
    prepare(kit, member, [1, 2, ...Object.values(heirs), 26])
    kit.energyMax = 27
    skillBySlot(kit, 'skill').hits = []
    return kit
  },
  hooks: {
    onBattleStart(api) {
      const allies = api.ctx.members.filter((m) => m.idx !== api.index)
      const count = allies.filter((m) => m.ch.path === 'Memory' || heirs[m.charId]).length
      Object.assign(api.custom, { sprite: null, contributors: {}, blessed: {}, dances: 0, story: 0 })
      future(api)
      api.setEnergy([0, 2, 3, 6][count] + (api.eidolon >= 2 ? 12 : 0))
      api.addBuff({ key: 'cy:talent', stat: 'dmgBonus', value: api.skillOf('talent').params[1] }, 'team')
      if (api.ctx.opts.techniques) zone(api)
      speed(api)
    },
    onDismissSprite(api) {
      if (cone(api, '23052')) endThisLove(api)
    },
    onAnyTurnStart: speed,
    ultReady(api) {
      const [, first, , next] = api.skillOf('ult').params
      return api.unit.energy >= (api.custom.sprite ? next : first)
    },
    actions(api) {
      return api.custom.sprite ? [{ slot: 'enhancedBasic', code: 'A+' }] : api.defaults
    },
    onAnyActionStart(api) {
      speed(api)
      if (api.actor === api.index || api.code === 'T') return
      const c = api.custom
      const memo = api.code === 'M'
      if (!memo && c.spent[api.actor]) return
      if (!memo) c.spent[api.actor] = true
      c.contributors[(memo ? 'm' : 'h') + api.actor] = true
      recollect(api, 1)
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (slot === 'memo') return
      if (api.phase === 'before') {
        if (slot === 'skill') {
          zone(api)
          recollect(api, params[2])
        }
        if (slot === 'basic' || slot === 'enhancedBasic') recollect(api, params[1])
        if (slot === 'ult') {
          api.setEnergy(api.unit.energy - params[3])
          if (!api.custom.sprite) activate(api)
        }
      } else future(api)
    },
    onAnyAction(api) {
      if (!api.isAttack) return
      const active = api.getBuff('cy:zone')
      if (!active) return
      const extra = api.eidolon >= 2 ? Math.min(0.24, Object.keys(api.custom.blessed).length * 0.06) : 0
      mirrorDamage(api, active.value + extra, 'Поле Кирены')
    },
    onActionResolved(api) {
      const id = api.ctx.members[api.actor].charId
      if (api.skill.slot === 'enhancedBasic' && heirs[id] === 13 && api.custom.blessed[id]) minuet(api)
      if (api.actor !== api.index || api.skill.slot !== 'ult') return
      const j = recipient(api)
      if (j >= 0) ode(api, j)
      else minuet(api)
      if (++api.custom.story >= api.member.ch.memory[26][1]) {
        api.custom.story = 0
        minuet(api, true)
      }
    },
  },
}
