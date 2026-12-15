// https://www.prydwen.gg/star-rail/characters/phainon
// https://news.17173.com/content/07302025/160313680.shtml
// https://hsr.keqingmains.com/cyrene/
import { character, consumeHp, restore } from '../health.js'
import { skillParams } from '../effects.js'
import { clearEidolons, clearTraces, skillById, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { highestHP } from './_erudition.js'

const timer = 'phainon:khaslana'
const allSkills = new Set(['1304', '1309', '1207', '1409', '8003', '8004'])
const allUltimates = new Set([
  '1009',
  '1101',
  '1104',
  '1105',
  '1110',
  '1211',
  '1217',
  '1306',
  '1309',
  '1409',
  '8005',
  '8006',
])
const singleUltimates = new Set(['1202', '1215', '1313'])

function target(api) {
  const m = api.ctx.members[api.actor]
  if (api.skill.slot === 'ult') {
    return allUltimates.has(m.charId) || (singleUltimates.has(m.charId) && m.allyTarget === api.index)
  }
  if (api.skill.slot !== 'skill') return false
  if (allSkills.has(m.charId)) return true
  if (m.charId === '1217') return Math.abs(api.index - m.allyTarget) <= 1
  if (m.charId === '1224') return m.allyTarget === api.index
  return ['Support', 'Defence', 'Restore'].includes(api.skill.tag) && m.allyTarget === api.index
}

function protection(api, { target, source, kind }) {
  if (kind || source === api.index || target !== api.index || api.custom.protectedTurn === api.unit.turns)
    return
  api.custom.protectedTurn = api.unit.turns
  api.addBuff({ key: 'ph:protection', stat: 'dmgBonus', value: 0.45, duration: 4, label: 'Пламя героев' })
}

function attack(api) {
  api.addBuff({ key: 'ph:atk', stat: 'atkPct', value: 0.5, maxStacks: 2, label: 'Облик героя' })
}

function scourge(api, n) {
  const c = api.custom
  c.scourge = Math.min(7, c.scourge + n)
}

function freeze(api) {
  const c = api.custom
  api.shared.territory = api.index
  // Khaslana acts via the countdown, never via the normal actor clock.
  // A turn interrupted by Q ends immediately. Its effects have not ticked.
  c.clocks = api.state.units.map((u) => {
    const remaining = u.inTurn ? 10000 / u.spdCur : Math.max(0, u.nextAv - api.av())
    u.nextAv = Number.MAX_SAFE_INTEGER
    if (u.inTurn) {
      u.pendingAdvance = 0
      u.inTurn = false
    }
    return remaining
  })
  c.frozen = {}
  for (const t of api.state.timers) {
    // Souldragon is attached to the Bondmate, not to its summoner.
    if (t.id === 'dan:souldragon' && api.state.custom['1414']?.bondmate === api.index) continue
    c.frozen[t.id] = Math.max(0, t.nextAv - api.av())
    t.nextAv = Number.MAX_SAFE_INTEGER
  }
}

function intervalSpeed(api) {
  const q = api.skillOf('ult').params
  const rate = api.eidolon >= 1 ? 0.66 + 0.015 * (api.custom.defeats ?? 0) : q[2]
  return api.member.panel._base.spd * rate * (q[3] - 1)
}
function start(api) {
  const c = api.custom
  const q = api.skillOf('ult').params
  const t = api.member.ch.transformed
  const lc = cone(api, '23044')
  c.saved = Math.max(0, api.unit.energy - q[1])
  c.turn = 0
  api.setEnergy(0)
  freeze(api)
  scourge(api, t[0])
  api.addDebuff({ key: 'ph:weak', stat: 'weak_Physical', value: 1, scope: 'aoe', persist: true })
  api.addBuff({ key: 'ph:transformed', stat: 'atkPct', value: t[3], label: 'Каслана' })
  api.addBuff({ key: 'ph:hp', stat: 'hpPct', value: t[4] })
  if (api.eidolon >= 1) api.addBuff({ key: 'ph:e1', stat: 'critDmg', value: 0.5, duration: 3 })
  if (api.eidolon >= 2) api.addBuff({ key: 'ph:e2', stat: 'resPen_Physical', value: 0.2 })
  if (lc) api.addBuff({ key: 'ph:sun', stat: 'dmgBonus', value: lc[2], label: 'Палящее солнце' })
  if (c.ode) {
    api.addBuff({ key: 'ph:ode', stat: 'critRate', value: c.ode[0] })
    api.addBuff({ key: 'ph:overflow', stat: 'critDmg', value: Math.min(c.saved * c.ode[5], c.ode[6]) })
  }
  // 0%, 1/7, ..., 100% of ONE base interval, not eight full turns.
  api.addTimer({
    id: timer,
    name: 'Каслана',
    spd: intervalSpeed(api),
    av: api.av(),
    data: { keepClock: true },
  })
}

function end(api) {
  const c = api.custom
  api.removeTimer(timer)
  delete api.shared.territory
  delete api.shared.soulscorch
  for (const key of ['ph:hp', 'ph:transformed', 'ph:e2', 'ph:ode', 'ph:overflow']) api.removeBuff(key)
  api.removeBuff('ph:weak', 'enemy')
  for (const [i, u] of api.state.units.entries()) {
    // An ally may have left a separate Departed state while the action
    // order was frozen. Its saved clock was infinite at that point.
    u.nextAv = api.av() + (u.returnDistance != null ? (u.returnDistance * 10000) / u.spdCur : c.clocks[i])
    delete u.returnDistance
  }
  for (const t of api.state.timers) if (c.frozen[t.id] != null) t.nextAv = api.av() + c.frozen[t.id]
  api.setEnergy(c.saved + 3)
  attack(api)
  api.addBuff({ key: 'ph:spd', stat: 'spdPct', value: api.member.ch.transformed[5], duration: 1 }, 'team')
}

function finalHit(api, early = false) {
  const c = api.custom
  const q = api.skillOf('ult')
  const remaining = q.params[3] - c.turn
  const ratio = Math.max(0, 1 - remaining * api.member.ch.transformed[2])
  const hit = {
    mult: (q.params[0] * ratio) / api.ctx.enemyCount,
    scaling: 'atk',
    dmgType: 'ult',
    target: 'aoe',
  }
  api.cast({ ...q, slot: 'final', hits: [hit], name: 'Каслана · финальный удар' }, { code: 'Q+' })
  if (api.cleared() && api.state.reachedAt != null) return
  if (!c.ode || early) {
    end(api)
    return
  }
  c.turn = 0
  scourge(api, c.ode[8])
  if (!api.cleared()) step(api)
}

function meteor(api) {
  const s = api.skillOf('enhancedSkill')
  const p = s.params
  const n = api.ctx.enemyCount
  // The chosen rotation waits for a full four-Scourge meteor.
  const count = p[2] * p[3]
  const hits = [
    { mult: p[1], scaling: 'atk', target: 'random', count, dmgType: 'skill' },
    { mult: p[0] / n, scaling: 'atk', target: 'aoe', dmgType: 'skill' },
  ]
  const parts = [
    { random: s.toughness.main * count, hits: [hits[0]] },
    { aoe: s.toughness.aoe, hits: [hits[1]] },
  ]
  api.cast({ ...s, hits, toughness: { parts }, meteor: true }, { code: 'E+' })
}

function taunt(api) {
  const s = api.skillOf('soulscorch')
  scourge(api, api.ctx.enemyCount)
  api.shared.soulscorch = true
  api.cast({ ...s, slot: 'enhancedSkill', hits: [], noCoup: true }, { code: 'W' })
  api.enemy().nextAv = api.av()
}

function counter(api) {
  const s = api.skillOf('soulscorch')
  const p = s.params
  const stacks = api.ctx.enemyCount + 1 + (api.eidolon >= 4 ? 4 : 0)
  const hit = { scaling: 'atk', dmgType: 'skill', asFua: true, finalMultiplier: 1 + p[4] * stacks }
  const hits = [
    { ...hit, target: 'aoe', mult: p[0] },
    { ...hit, target: 'random', mult: p[3], count: p[2] },
  ]
  delete api.shared.soulscorch
  api.cast({ ...s, slot: 'counter', hits, noCoup: true }, { code: 'F' })
}

function step(api, bonus = false) {
  const c = api.custom
  if (c.ode) consumeHp(api, api.index, c.hpRatio * c.ode[1])
  if (!bonus && ++c.turn === api.skillOf('ult').params[3]) return finalHit(api)
  if (c.scourge >= 4) {
    meteor(api)
    if (api.eidolon >= 2 && !api.cleared()) step(api, true)
  } else if (api.ctx.enemyCount >= 3 && !api.enemy().broken && !api.ctx.enemyCfg.alwaysBroken) {
    taunt(api)
  } else {
    api.cast('enhancedBasic', { code: 'A+' })
  }
}

function recover(api, fraction) {
  const t = character(api)
  restore(api, t, t.max * fraction)
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    member.disabledEffects = [...(member.disabledEffects || []), 'lc:23044:1', 'lc:23044:2']
    for (const s of kit.skills) {
      s.effects = []
      s.specials = []
    }
    kit.energyMax = member.eidolon >= 6 ? Number.MAX_SAFE_INTEGER : 15
    kit.enhancedByTimer = true
    const t = skillById(kit, '140805')
    kit.transformed = skillParams(kit, member, { ...t, slot: 'talent' })
    const w = skillById(kit, '140809')
    w.params = [skillParams(kit, member, w)]
    w.slot = 'soulscorch'
    skillBySlot(kit, 'ult').hits = []
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.hpRatio ??= 1
      api.custom.scourge = 0
      api.setEnergy(api.eidolon >= 6 ? 7 : 1)
      attack(api)
      const lc = cone(api, '23044')
      if (lc) api.addBuff({ key: 'ph:ignore', stat: 'defIgnore', value: lc[1] })
    },
    onWaveReady(api) {
      if (api.state.shared.territory == null && api.ctx.openingActor === api.index)
        api.cast('technique', { code: 'T' })
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onDefeat(api) {
      if (api.eidolon < 1 || (api.custom.defeats ?? 0) >= 12) return
      api.custom.defeats = (api.custom.defeats ?? 0) + 1
      if (api.shared.territory === api.index) api.setTimerSpd(timer, intervalSpeed(api))
    },
    onOde(api, p) {
      api.custom.ode = p
      api.gainEnergy(p[7])
    },
    onTurnStart(api) {
      api.removeBuff('ph:sun')
    },
    ultReady(api) {
      return api.unit.energy >= api.skillOf('ult').params[1]
    },
    onTimer(api) {
      if (api.timer.id === timer) step(api)
    },
    onRestored: protection,
    onShielded: protection,
    onEnergyProvided(api) {
      if (api.shared.territory == null) api.gainEnergy(1)
    },
    // https://www.prydwen.gg/star-rail/characters/phainon
    // The fatal hit heals Khaslana and interrupts his countdown. Queue
    // the reduced finisher after the attack receipt, before the next move.
    onAbducted(api) {
      // Sleepie's forced death cancels Khaslana. The team receives
      // the exit SPD buff but the usual reduced Final Blow never lands.
      // https://www.reddit.com/r/HonkaiStarRail/comments/1m7rza9/
      if (api.shared.territory !== api.index) return false
      delete api.custom.earlyFinal
      end(api)
      return true
    },
    onMortalHit(api) {
      if (api.shared.territory !== api.index) return false
      recover(api, api.member.ch.transformed[1])
      api.custom.earlyFinal = true
      return true
    },
    onIncomingDot(api) {
      if (!api.custom.earlyFinal) return
      delete api.custom.earlyFinal
      finalHit(api, true)
    },
    onEnemyAttack(api) {
      if (!api.targets.includes(api.index)) return
      if (api.shared.territory == null) {
        api.gainEnergy(1)
      } else if (api.custom.earlyFinal) {
        delete api.custom.earlyFinal
        finalHit(api, true)
      } else if (!api.calculated && api.custom.hpRatio * api.stats().hp <= 1 + 1e-8) {
        recover(api, api.member.ch.transformed[1])
        finalHit(api, true)
      }
    },
    onEnemyTurnEnd(api) {
      if (api.shared.soulscorch) counter(api)
    },
    onAnyAction(api) {
      if (api.actor === api.index || api.shared.territory != null || !target(api)) return
      api.gainEnergy(1)
      const t = api.skillOf('talent').params
      api.addBuff({ key: 'ph:crit', stat: 'critDmg', value: t[0], duration: t[1] })
      // Huohuo explicitly skips teammates without normal Energy.
      if (api.skill.slot === 'ult' && api.ctx.members[api.actor].charId === '1217') api.gainEnergy(1)
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      const c = api.custom
      if (api.phase === 'before') {
        if (slot === 'skill') api.gainEnergy(p[2])
        if (slot === 'enhancedBasic') scourge(api, p[2])
        if (api.skill.meteor && !api.skill.coup) c.scourge -= p[2]
        if (slot === 'technique' && !api.state.transition) {
          scourge(api, p[1])
          api.gainSP(p[3])
          for (const m of api.ctx.members) if (m.idx !== api.index) api.gainEnergy(p[2], m.idx)
        }
        return
      }
      if (slot === 'ult') return start(api)
      if (api.shared.territory == null || !api.skill.hits.length) return
      if (api.skill.meteor && api.eidolon >= 6) {
        const position = highestHP(api)
        if (position != null)
          api.deal(
            { scaling: 'true', dmgType: 'true', ref: api.entry.damage, mult: 0.36, position },
            'Каслана · E6',
            api.entry,
          )
      }
      if (c.ode) {
        api.deal(
          { mult: c.ode[3], element: 'Fire', target: 'random', count: c.ode[2], dmgType: 'additional' },
          'Вечное горение',
          api.entry,
        )
      }
      recover(api, api.member.ch.transformed[6])
    },
  },
}
