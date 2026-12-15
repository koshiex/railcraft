// https://www.prydwen.gg/star-rail/characters/march-7th-swordmaster
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { check } from '../random.js'

const attackPaths = new Set(['Mage', 'Warrior', 'Rogue', 'Memory', 'Elation'])

function shifu(api) {
  return api.ctx.members[api.custom.shifu]
}

function designate(api) {
  const j = api.member.allyTarget
  const ally =
    api.ctx.members.find((m) => m.idx !== api.index && j === m.idx) ||
    api.ctx.members.find((m) => m.idx !== api.index)
  if (!ally) return
  api.custom.shifu = ally.idx
  api.addBuff(
    { key: 'march:shifu', stat: 'spdPct', value: api.skill.params[0], label: 'Наставник' },
    ally.idx,
  )
  if (api.eidolon >= 1) api.addBuff({ key: 'march:e1', stat: 'spdPct', value: 0.1 })
}

function charge(api, n) {
  const [cost, value, max] = api.skillOf('talent').params
  const c = api.custom
  const ready = c.charge >= cost
  c.charge = Math.min(max, c.charge + n)
  if (!ready && c.charge >= cost) {
    api.addBuff({ key: 'march:ready', stat: 'dmgBonus', value, label: 'Усиленная атака' })
    api.advance(1)
  }
}

function perHit(api, hit, base) {
  const ally = shifu(api)
  const hits = [hit]
  let main = base
  if (ally) {
    const p = api.skillOf('skill').params
    if (attackPaths.has(ally.ch.path)) {
      hits.push({
        scaling: 'atk',
        mult: p[1],
        element: ally.element,
        dmgType: 'additional',
        target: 'single',
        count: hit.count,
      })
    } else main *= 1 + p[2]
  }
  return { main, hits }
}

function basic(api) {
  const s = api.skillOf('basic')
  return perHit(api, s.hits[0], s.toughness.main)
}

function enhanced(api, n, entry) {
  const s = api.skillOf('enhancedBasic')
  const p = s.params
  const q = api.skillOf('ult').params
  const guaranteed = p[2] + (api.custom.fortified ? q[1] : 0)
  const probability = p[1] + (api.custom.fortified ? q[2] : 0)
  if (n >= guaranteed + p[3] || api.custom.chainEnded) return {}
  // Each additional impact needs every preceding extra to have landed.
  // In a trial stop on the first failure, including the paired Shifu hit.
  if (api.state.rng && n >= guaranteed && !check(api, 'Март 7 · дополнительный удар', probability, entry)) {
    api.custom.chainEnded = true
    return {}
  }
  const count = api.state.rng ? 1 : probability ** Math.max(0, 1 + n - guaranteed)
  return perHit(api, { ...s.hits[0], count }, s.toughness.main * count)
}

function teach(api) {
  api.custom.charge -= api.skillOf('talent').params[0]
  api.custom.fortified = false
  delete api.custom.chainEnded
  api.removeBuff('march:e6')
  api.removeBuff('march:ready')
  const ally = shifu(api)
  if (!ally) return
  api.addBuff({ key: 'march:cd', stat: 'critDmg', value: 0.6, duration: 2 }, ally.idx)
  api.addBuff({ key: 'march:be', stat: 'breakEffect', value: 0.36, duration: 2 }, ally.idx)
}

function swordplay(api) {
  const lc = cone(api, '23012')
  if (!lc || api.custom.cooldown > 0) return
  const cr = Math.max(0, Math.min(1, api.stats().critRate + (api.stats().bag.critRate_basic || 0)))
  if (api.ctx.opts.critMode === 'always') return
  if (api.state.rng) {
    const missed = api.entry.hits.some(
      (h) =>
        h.type === 'basic' && h.charId === api.member.charId && h.factors?.chance < 1 && !h.factors.critCount,
    )
    if (!missed) return
    api.addBuff({ key: 'march:cone', stat: 'critRate', value: lc[1], duration: lc[2] })
    api.custom.cooldown = lc[3]
    return
  }
  if (cr === 1 && api.ctx.opts.critMode !== 'never') return
  // Probability of at least one non-critical hit. An optional hit has
  // to happen and all earlier hits have to be critical to add a new case.
  let proc = 0
  let prefix = 1
  for (const h of api.entry.hits) {
    if (h.type !== 'basic') continue
    proc += prefix * (1 - cr) * h.factors.rolls
    prefix *= cr
  }
  const value = lc[1] * (api.ctx.opts.critMode === 'never' ? 1 : proc)
  api.addBuff({ key: 'march:cone', stat: 'critRate', value, duration: lc[2] })
  api.custom.cooldown = lc[3]
}

export const override = {
  patchKit(kit) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) s.effects = []
    skillBySlot(kit, 'basic').toughness.parts = [basic]
    skillBySlot(kit, 'enhancedBasic').toughness.parts = Array.from(
      { length: 8 },
      (_, i) => (api, entry) => enhanced(api, i, entry),
    )
    return kit
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { shifu: -1, charge: 0, ready: true, cooldown: 0 })
      api.advance(0.25)
      if (!api.ctx.opts.techniques) return
      const [max, amount] = api.skillOf('technique').params
      const others = api.ctx.members.filter(
        (m) =>
          m.idx !== api.index &&
          m.skills.technique &&
          (m.skills.technique.tag !== 'MazeAttack' || m.idx === api.ctx.openingActor),
      )
      charge(api, Math.min(max, others.length))
      api.gainEnergy(amount, api.index, { regen: true })
    },
    onTurnStart(api) {
      api.custom.ready = true
      if (api.custom.cooldown) api.custom.cooldown--
      if (api.eidolon >= 4) api.gainEnergy(5, api.index, { regen: true })
    },
    actions(api) {
      if (api.custom.charge >= api.skillOf('talent').params[0]) return [{ code: 'A+', slot: 'enhancedBasic' }]
      if (api.teamSize === 1 || shifu(api)) return [{ code: 'A', slot: 'basic' }]
      return api.defaults
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'before') {
        if (slot === 'skill') designate(api)
        if (slot === 'enhancedBasic' && api.custom.fortified && api.eidolon >= 6) {
          api.addBuff({ key: 'march:e6', stat: 'critDmg_basic', value: 0.5 })
        }
        const element = shifu(api)?.element
        if (
          element &&
          (api.ctx.enemyWeak[element] || api.enemy().debuffs.some((b) => b.stat === 'weak_' + element))
        ) {
          api.addBuff({ key: 'march:weak', stat: 'ignoreWeakness', value: 1 })
        }
        return
      }
      api.removeBuff('march:weak')
      if (slot === 'basic' || slot === 'enhancedBasic') swordplay(api)
      if (slot === 'basic') charge(api, api.skill.params[1])
      if (slot === 'enhancedBasic') teach(api)
      if (slot === 'ult') {
        api.custom.fortified = true
      }
    },
    onActionResolved(api) {
      if (api.actor !== api.custom.shifu || (!api.isAttack && api.skill.slot !== 'ult')) return
      charge(api, 1)
      if (
        !api.isAttack ||
        !api.custom.ready ||
        api.eidolon < 2 ||
        !['basic', 'skill', 'enhancedBasic', 'enhancedSkill'].includes(api.skill.slot)
      )
        return
      api.custom.ready = false
      const { hits, main } = perHit(
        api,
        { scaling: 'atk', mult: 0.6, dmgType: 'fua', target: 'single', count: 1 },
        15,
      )
      const t = api.skillOf('talent')
      api.cast({ ...t, slot: 'fua', energyGain: 5, hits, toughness: { main } }, { code: 'F' })
      charge(api, 1)
    },
  },
}
