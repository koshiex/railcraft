// https://hsr.keqingmains.com/castorice/
// https://www.prydwen.gg/star-rail/characters/castorice
// https://news.17173.com/content/04102025/135106356.shtml
import { skillBySlot } from './_util.js'
import { hpFraction } from './_erudition.js'
import { cone, dismiss, drainParty, memoAction, party, prepare, restore, summon } from './_memory.js'

const cap = 34000 // Equilibrium levels 5 and 6
const timer = 'cast:netherwing'

// The healing cap is per recipient and per action, including enemy skills.
// All hits of the same attack share one allowance.
function resetHealing(api) {
  api.custom.restored = {}
}

function speed(api) {
  if ((api.custom.hpRatio ?? 1) >= 0.5) {
    api.addBuff({ key: 'cast:torch', stat: 'spdPct', value: 0.4, label: 'Обратный факел' })
  } else api.removeBuff('cast:torch')
}

function charge(api, amount) {
  const dragon = api.custom.sprite
  if (dragon?.depleted) return
  if (dragon) dragon.hpRatio = Math.min(1, dragon.hpRatio + amount / cap)
  else {
    if (api.custom.ode) {
      const overflow = Math.max(0, api.unit.energy + amount - cap)
      api.custom.overflow = Math.min(cap, (api.custom.overflow || 0) + overflow)
    }
    api.gainEnergy(amount)
  }
}

function flower(api) {
  const lc = cone(api, '23040')
  if (lc)
    api.addBuff({
      key: 'cast:flower',
      stat: 'defIgnore',
      value: lc[1],
      duration: lc[2],
      label: 'Цветок смерти',
    })
}

function damageBuff(api) {
  const [, value, maxStacks, duration] = api.skillOf('talent').params
  api.addBuff({
    key: 'cast:talent',
    stat: 'dmgBonus',
    value,
    maxStacks,
    duration,
    label: 'Урон при потере HP',
  })
}

function lose(api, loss) {
  if (loss.kind !== 'netherwing') charge(api, loss.amount)
  damageBuff(api)
  if (loss.target === api.index && !loss.kind) {
    speed(api)
    if (api.unit.inTurn || api.custom.spending) flower(api)
  }
}

function callDragon(api, ratio) {
  const [spd, , , shred] = api.skillOf('ult').params
  const [value, duration] = api.member.ch.memory[5]
  api.setEnergy(0)
  const ode = api.custom.ode
  const extra = ode
    ? ((ode[1] + (api.ctx.enemyCount <= ode[5] ? ode[4] : 0)) * 100 * (api.custom.overflow || 0)) / cap
    : 0
  api.custom.overflow = 0
  summon(api, 'netherwing', 0, cap, ratio)
  Object.assign(api.custom.sprite, { extra, turns: 0, breaths: 0, free: api.eidolon >= 2 ? 2 : 0 })
  if (api.eidolon >= 2) {
    api.custom.ardent = true
    api.advance(1)
  }
  api.addTimer({ id: timer, name: 'Дракон', spd, av: api.av() })
  api.addDebuff({ key: 'cast:land', stat: 'resShred', value: shred, label: 'Снижение сопротивления' })
  api.addBuff({ key: 'cast:roar', stat: 'dmgBonus', value, duration, label: 'Рёв дракона' }, 'team')
}

function leave(api) {
  const [, , fraction, flat] = api.member.ch.memory[6]
  const amount = fraction * api.stats().hp + flat
  for (const t of party(api)) {
    if (t.kind !== 'netherwing') restore(api, t, amount, true)
  }
  api.removeTimer(timer)
  api.removeBuff('cast:land', 'enemy')
  dismiss(api)
  const lc = cone(api, '23040')
  if (lc) api.advance(lc[3])
}

function boostBreath(api) {
  api.addBuff({
    key: 'cast:breath',
    stat: 'dmgBonus_memo',
    value: 0.3,
    maxStacks: 6,
    label: 'Дыхание дракона',
  })
}

// Netherwing can also pay its final HP while protecting an ally. Its
// deathrattle is an attack of its own without an extra breath or A6 stack.
function afterProtection(api) {
  const dragon = api.custom.sprite
  if (!dragon?.depleted) return
  dragon.hpRatio = 0
  breathe(api)
}

function breathe(api) {
  const dragon = api.custom.sprite
  const p = api.member.ch.memory[2]
  const finish = api.member.ch.memory[6]
  const turns = api.skillOf('ult').params[1]
  dragon.turns++
  // KQM's burst rotation for 1–2 targets. In AoE save HP for up to
  // three turns if two breaths can be used without detonating.
  const hold = api.ctx.enemyCount >= 3 && dragon.turns < turns && dragon.hpRatio > 2 * p[0]
  const hits = []
  while (dragon.hpRatio > 1e-9) {
    if (dragon.free > 0) dragon.free--
    else {
      dragon.hpRatio = Math.max(0, dragon.hpRatio - p[0])
      damageBuff(api)
      flower(api)
    }
    hits.push({ mult: p[Math.min(++dragon.breaths, 3)], target: 'aoe' })
    if (hold && hits.length >= (api.eidolon >= 2 ? 4 : 2)) break
  }
  api.custom.breathHits = hits.length
  const exploding = dragon.hpRatio <= 1e-9 || dragon.turns >= turns
  const count = exploding ? finish[1] + (api.eidolon >= 6 ? 3 : 0) : 0
  if (exploding) {
    const hit = { mult: finish[0] + dragon.extra, target: 'random' }
    if (api.ctx.hasEnemyHP && (api.eidolon >= 1 || api.ctx.enemyCfg.reinforcements)) {
      // Check current HP again before every finishing bounce.
      for (let i = 0; i < count; i++) hits.push({ ...hit, count: 1 })
    } else hits.push({ ...hit, count })
  }
  // Consecutive breaths form one attack, not independent action triggers.
  if (api.custom.breathHits) boostBreath(api)
  if (api.eidolon >= 6) api.addBuff({ key: 'cast:weak', stat: 'ignoreWeakness', value: 1 })
  const toughness = hits.map((hit) => (hit.target === 'aoe' ? { aoe: 30 } : { random: 15 * hit.count }))
  memoAction(
    api,
    dragon.depleted ? 'Прощание дракона' : exploding ? 'Дыхание и прощание дракона' : 'Дыхание дракона',
    hits,
    0,
    toughness,
    'netherwing',
  )
  api.removeBuff('cast:breath')
  api.removeBuff('cast:weak')
  api.custom.breathHits = 0
  if (exploding) leave(api)
}

export const override = {
  patchKit(kit, member) {
    prepare(kit, member, [1, 2, 10, 11])
    kit.energyMax = cap
    const enhanced = skillBySlot(kit, 'enhancedSkill')
    enhanced.hits = [1, 2].map((param) => ({
      scaling: 'hp',
      param,
      target: 'aoe',
      dmgType: 'skill',
      asMemo: param === 2,
    }))
    return kit
  },
  hooks: {
    finalAgainst(api, hit, position) {
      if (api.eidolon < 1 || (hit.dmgType !== 'memo' && hit.sourceSlot !== 'enhancedSkill')) return 1
      const hp = hpFraction(api, position)
      return hp <= 0.5 ? 1.4 : hp <= 0.8 ? 1.2 : 1
    },
    onBattleStart(api) {
      api.custom.sprite = null
      resetHealing(api)
      api.custom.opening =
        api.ctx.opts.techniques && (api.ctx.openingActor < 0 || api.ctx.openingActor === api.index)
      api.setEnergy(api.custom.opening ? 0 : cap * api.skillOf('technique').params[3])
      speed(api)
      if (api.eidolon >= 6) api.addBuff({ key: 'cast:e6', stat: 'resPen_Quantum', value: 0.2 })
    },
    onBattleReady(api) {
      if (api.custom.opening) api.cast('technique', { code: 'T' })
    },
    ultReady(api) {
      return !api.custom.sprite && api.unit.energy >= cap - 1e-8
    },
    actions(api) {
      return api.defaults.map((a) =>
        api.custom.sprite && a.slot === 'skill' ? { code: 'E+', slot: 'enhancedSkill' } : a,
      )
    },
    onAnyActionStart: resetHealing,
    onEnemyActionStart: resetHealing,
    onAction(api) {
      if (api.phase !== 'before') return
      const slot = api.skill.slot
      if (slot === 'ult') callDragon(api, 1)
      if (slot === 'technique') callDragon(api, api.skill.params[1])
      if (slot === 'enhancedSkill' && api.custom.ardent) {
        api.custom.ardent = false
        // This direct E2 grant is Newbud, not a heal for the active summon.
        api.gainEnergy(cap * 0.3)
      }
      if (['skill', 'enhancedSkill', 'technique'].includes(slot)) {
        api.custom.spending = slot !== 'technique'
        drainParty(api, api.skill.params[0], 'netherwing')
        api.custom.spending = false
      }
    },
    onHpLoss: lose,
    onSpriteHpLoss: lose,
    onEnemyAttack: afterProtection,
    onTeamDot: afterProtection,
    onRestored(api, event) {
      if (event.target === api.index && !event.kind) speed(api)
      if (event.noNewbud || event.kind === 'netherwing') return
      const total = api.custom.restored
      const credit = Math.min(cap * 0.12 - (total[event.key] || 0), event.amount)
      total[event.key] = (total[event.key] || 0) + credit
      charge(api, credit)
    },
    onTimer(api) {
      if (api.timer.id === timer && api.custom.sprite) breathe(api)
    },
    onHit(api) {
      if (api.hit.dmgType === 'memo' && api.hit.idx < api.custom.breathHits - 1) boostBreath(api)
    },
  },
}
