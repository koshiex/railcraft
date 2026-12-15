// Shared state is branch-local. Never mutate resolved skills or queue callbacks
// capturing a beam-search branch. Participant ID, not squad slot, sets order.
// https://honkai-star-rail.fandom.com/wiki/Aha_Instant
// https://www.prydwen.gg/star-rail/characters/aha
import { ahaBases } from '../../../shared/aha.js'
import { hookApi, actionCandidates } from '../sim.js'
import { freeControl } from '../enemy-effects.js'
import { relicBonuses } from '../effects.js'
import { clearEidolons, clearTraces } from './_util.js'

// HoYoverse preview cards, consolidated at
// https://bittopup.com/article/evanescia-team-aha-teammates-that-feed-her
const order = ['1503', '1502', '8009', '8010', '1501', '1505', '1513', '1506', '1511']
const participantID = {
  1503: 104,
  1502: 116,
  8009: 120,
  8010: 120,
  1501: 144,
  1505: 146,
  1513: 156,
  1506: 999,
  1511: 0,
}

export function lowerID(api, i) {
  return participantID[api.ctx.members[i].charId] < participantID[api.member.charId]
}

export function prepareKit(kit, member) {
  clearTraces(kit)
  clearEidolons(kit)
  for (const s of kit.skills) {
    s.effects = []
    s.specials = []
  }
  kit._sets = Object.fromEntries(relicBonuses(member.relics).map((s) => [s.id, s.pieces]))
  kit._ascension = kit.skills.find((s) => s.id === kit.id + '29').params
  return kit
}

export function actor(api, i) {
  return i === api.index ? api : hookApi(api.state, api.ctx, i)
}

import { preferredAlly } from '../allies.js'

export function partner(api) {
  // A direct engine caller can reassign the manual partner between turns.
  const i = api.member.policy.buffTarget == null ? api.member.allyTarget : preferredAlly(api.ctx, api.member)
  return i === api.index ? -1 : i
}

export function cone(api, id) {
  const item = api.member.member.lightcone
  return item?.id === id ? api.ctx.data.lightcones[id].params[(item.superimposition || 1) - 1] : null
}

export function elationCount(api) {
  return api.ctx.members.filter((m) => m.ch.path === 'Elation').length
}

export function ascension(api) {
  const tier = api.shared.faces
  return tier ? api.member.ch._ascension[tier - 1] : null
}

export function elationHit(mult, joke, target = 'single', count = 1) {
  return { scaling: 'elation', dmgType: 'elation', mult, count, target, joke }
}

function each(api, hook, ...args) {
  for (const i of api.shared.participants || []) {
    if (api.cleared()) break
    api.ctx.members[i].hooks[hook]?.(actor(api, i), ...args)
  }
}

function relicThreshold(api) {
  const sets = api.member.ch._sets
  if (sets[129] === 4) {
    const stacks = Math.min(10, Math.floor((api.shared.jokeTotal || 0) / 5))
    api.addBuff({ key: 'elation:129', stat: 'defIgnore_elation', value: 0.1 + 0.01 * stacks })
  }
  if (sets[325]) {
    const degree = api.stats().elation
    const value = degree >= 0.8 ? 0.32 : degree >= 0.4 ? 0.2 : 0
    if (value > (api.custom.highestCrit || 0)) {
      api.custom.highestCrit = value
      api.addBuff({ key: 'elation:325', stat: 'critDmg', value })
    }
  }
}

export function supportGear(api, i) {
  if (i < 0 || api.member.ch._sets[133] !== 4) return
  // Dreamlit Actor stacks across wearers. Recasts by the same wearer refresh.
  const key = 'elation:133:' + api.index
  api.addBuff({ key, stat: 'elation', value: 0.16, duration: 3 }, i)
  if (api.custom.gr >= 10) {
    api.addBuff({ key: key + ':cd', stat: 'critDmg', value: 0.12, duration: 3 }, 'team')
  }
  refreshAll(api)
}

export function refreshAll(api) {
  each(api, 'refreshElation')
  each(api, 'refreshRelics')
}

export function gainJoke(api, n) {
  if (!(n > 0)) return
  api.addShared('joke', n)
  api.addShared('jokeTotal', n)
  each(api, 'onPunchline', n)
  refreshAll(api)
}

// Each batch of Certified Banger expires independently. Pearl uses it as
// persistent Repellency. Yao Guang, Waveflair and Evanescia E6 add a turn.
export function gainGR(api, i, n, temporary = false) {
  if (!(n > 0)) return
  const owner = actor(api, i),
    c = owner.custom
  c.gr ??= 0
  c.batches ??= []
  // Evanescia A2 transfers part of the original gain, leaving the
  // remainder on the lower-ID owner. A6 later observes that remainder.
  const eva = api.findMember('1505')
  if (eva >= 0 && eva !== i) {
    const receiver = actor(api, eva)
    if (lowerID(receiver, i)) {
      const moved = n * 0.5
      n -= moved
      gainGR(api, eva, moved * (receiver.eidolon >= 2 ? 1.5 : 1))
    }
  }
  const pearl = owner.member.charId === '1503'
  if (pearl) n = Math.min(n, (ascension(owner)?.[0] ?? 50) - c.gr)
  if (n <= 0) return 0
  c.gr += n
  if (!pearl && !temporary) {
    c.batches.push({ n, end: owner.unit.turns + duration(owner) })
  }
  owner.member.hooks.onBanger?.(owner, n)
  return n
}

function duration(owner) {
  const id = owner.member.charId
  return id === '1502' || id === '1513' || (id === '1505' && owner.eidolon >= 6) ? 3 : 2
}

export function greatFortune(api, opening = false) {
  const p = cone(api, '23054')
  if (!p) return
  const buff = { duration: p[3], tickOnCaster: true }
  const key = 'great-fortune:' + api.index
  api.addBuff({ ...buff, key: key + ':rate', stat: 'critRate', value: p[1] }, 'team')
  api.addBuff({ ...buff, key: key + ':cd', stat: 'critDmg', value: p[2] }, 'team')
  api.addBuff({ ...buff, key: key + ':regen', stat: 'energyRegen', value: p[4] })
  if (opening) api.gainEnergy(p[5])
}

export function standalone(api, i, counted, modifiers = {}) {
  const owner = actor(api, i)
  const moment = { counted, fixed: true, standalone: true, boost: 1, ...modifiers }
  owner.member.hooks.onMoment?.(owner, moment)
}

function timerBase(api) {
  const aeon = api.findMember('1511')
  return aeon < 0 ? ahaBases[api.ctx.opts.aha ?? 'off'] : api.ctx.members[aeon].panel._base.spd
}
export function ahaSpeed(api) {
  const base = timerBase(api)
  const speeds = api.ctx.members
    .filter((m) => m.ch.path === 'Elation')
    .map((m) => api.stats(m.idx).spd)
    .sort((a, b) => b - a)
  return speeds.reduce((sum, spd, i) => sum + spd / (5 * 2 ** i), base + (api.shared.waveSpeed || 0))
}

export function syncSpeed(api) {
  if (!api.shared.participants) return
  const spd = ahaSpeed(api)
  if (api.shared.ahaSpeed !== spd) {
    api.shared.ahaSpeed = spd
    api.setTimerSpd('ahaMoment', spd)
  }
}

export function runMoment(api, fixed, boost = 1) {
  if (api.cleared()) return
  const counted = fixed ?? api.shared.joke
  const moment = {
    counted,
    boost,
    damage: api.state.dmg,
    trueDamage: api.state.byType.true,
    fixed: fixed != null,
  }
  api.log({
    action: 'AHA',
    skillName: 'Момент Ахи',
    charId: null,
    energy: null,
    punchline: counted,
    ahaSpeed: api.shared.ahaSpeed,
    fixedMoment: moment.fixed,
  })
  api.shared.inMoment = true
  // StageAbility_Elation Skill04 dispels control across the path before
  // the first participant acts. An isolated Elation Skill has no such effect.
  for (const i of api.shared.participants) freeControl(actor(api, i))
  each(api, 'onMoment', moment)
  if (api.cleared()) {
    api.shared.inMoment = false
    return
  }
  for (const i of api.shared.participants) gainGR(api, i, counted)
  if (!moment.fixed) {
    // Gains caused by these Elation Skills belong to the next Instant.
    api.shared.joke = Math.max(0, api.shared.joke - counted)
    const aeon = api.findMember('1511')
    if (aeon >= 0) {
      const owner = actor(api, aeon)
      owner.custom.thresholdUsed = false
      const refund = ascension(owner)?.[0] || 0
      gainJoke(api, Math.floor(counted * refund))
    }
  }
  // E1 Sparxie grants Punchline AFTER consumption, including extra Instants.
  api.shared.inMoment = false
  each(api, 'afterMoment', moment)
  refreshAll(api)
  syncSpeed(api)
}

// A genuine additional turn must neither replace a regular turn nor decrement
// timed effects. Schedule it independently and resolve the configured action.
// It cannot be interrupted by an Ultimate between its grant and its action.
export function extraAction(api, i, bonus = {}) {
  const sequence = api.addShared('extraActions', 1)
  api.addTimer({ id: 'elationExtra:' + sequence, av: api.av(), spd: 100, data: { i, ...bonus } })
}

function resolveExtra(api) {
  const { i, cb = 0, punchline = 0 } = api.timer.data
  const owner = actor(api, i)
  const tier = ascension(api)
  const received = cb ? gainGR(api, i, cb, true) : 0
  if (punchline) gainJoke(api, punchline)
  const action = actionCandidates(api.state, api.ctx, i)[0]
  if (action.run) action.run(owner)
  else if (action.slot) owner.cast(action.slot, { code: action.code, spCost: action.spCost })
  if (punchline) {
    // The temporary resources vanish, but effects they triggered (e.g. MMR)
    // stay. Retained Banger gets its own two-turn batch, not a second proc.
    const kept = Math.floor(received * (tier?.[1] || 0))
    owner.custom.gr -= received - kept
    if (kept) owner.custom.batches.push({ n: kept, end: owner.unit.turns + duration(owner) })
    if (received > kept) each(api, 'onBangerEnded', i, received - kept)
    api.shared.joke -= punchline - Math.floor(punchline * (tier?.[2] || 0))
    refreshAll(api)
  }
}

export const commonHooks = {
  onBattleStart(api) {
    api.shared.joke = 0
    api.custom.gr = 0
    api.custom.batches = []
  },
  // An earlier opening attack might have cleared the first wave before the
  // common timer could be registered. Do not duplicate an existing timer.
  onWaveReady(api) {
    if (!api.shared.participants) commonHooks.onBattleReady(api)
  },
  onBattleReady(api) {
    if (api.shared.participants) return
    const participants = order
      .map((id) => api.findMember(id))
      .filter((i) => i >= 0 && api.ctx.members[i].hooks.onMoment)
    api.shared.participants = participants
    const leader = actor(api, participants[0])
    const spd = (api.shared.ahaSpeed = ahaSpeed(api))
    leader.addTimer({ id: 'ahaMoment', spd })
    refreshAll(api)
    for (const i of participants) {
      const owner = actor(api, i)
      if (owner.member.ch._sets[329] && owner.stats().elation >= 0.4) owner.advance(0.4)
    }
    // Techniques resolve from left to right. Only the Elation skills
    // *inside* the Instant use the fixed participant priority above.
    if (api.ctx.opts.techniques && !api.state.transition) {
      for (const i of participants.toSorted((a, b) => a - b)) {
        if (api.cleared()) break
        api.ctx.members[i].hooks.openingTechnique?.(actor(api, i))
      }
    }
    syncSpeed(api)
    const base = timerBase(api)
    api.shared.ahaOpening = {
      base,
      speed: api.shared.ahaSpeed,
      source: api.findMember('1511') >= 0 ? 'party' : base === 80 ? 'default' : 'account',
    }
  },
  onTimer(api) {
    if (api.timer.id === 'ahaMoment') runMoment(api)
    if (api.timer.id.startsWith('elationExtra:')) {
      api.removeTimer(api.timer.id)
      resolveExtra(api)
    }
  },
  actions(api) {
    return api.defaults
  },
  refreshRelics: relicThreshold,
  onAnyAction(api) {
    if (api.shared.participants?.[0] === api.index) syncSpeed(api)
  },
  onAnyTurnEnd(api) {
    if (api.index !== api.shared.participants[0]) return
    const owner = actor(api, api.actor)
    const c = owner.custom
    if (owner.member.ch.path === 'Elation' && c.batches) {
      c.batches = c.batches.filter((batch) => {
        if (batch.end > owner.unit.turns) return true
        c.gr = Math.max(0, c.gr - batch.n)
        each(api, 'onBangerEnded', api.actor, batch.n)
        return false
      })
    }
    syncSpeed(api)
  },
}
