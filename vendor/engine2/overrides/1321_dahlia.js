// https://www.prydwen.gg/star-rail/characters/the-dahlia
// https://honkai-star-rail.fandom.com/wiki/The_Dahlia
import { dropEffects, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { attackPositions } from '../targets.js'

function partner(api) {
  const starter = api.ctx.openingActor
  if (starter >= 0 && starter !== api.index) return starter
  let best = -1
  let max = -Infinity
  for (const m of api.ctx.members) {
    if (m.idx === api.index) continue
    const effect = api.stats(m.idx).breakEffect
    if (effect > max) {
      best = m.idx
      max = effect
    }
  }
  return best
}

function share(api, duration) {
  const be = api.stats().breakEffect - (api.getBuff('htb:e4')?.value || 0)
  api.addBuff({ key: 'dahlia:be', stat: 'breakEffect', value: 0.5 + 0.24 * be, duration }, 'allies')
}

function refresh(api, event) {
  if (event.source === api.index || event.target !== api.index || event.kind) return
  if (api.custom.refresh === api.unit.turns) return
  api.custom.refresh = api.unit.turns
  share(api, 3)
}

function zone(api) {
  const [, duration, value] = api.skillOf('skill').params
  const buff = { duration, tickOnCaster: true }
  api.addBuff({ ...buff, key: 'dahlia:zone', stat: 'weaknessBreakEfficiency', value }, 'team')
  api.addBuff({ ...buff, key: 'dahlia:sb', stat: 'superBreakUnbroken', value: 1 }, 'team')
}

function wilt(api, duration, position) {
  const value = api.skillOf('ult').params[2]
  api.addDebuff({ key: 'dahlia:wilt', stat: 'defShred', value, duration, scope: 'aoe' }, position)
  const elements = new Set(api.custom.dancers.map((i) => api.ctx.members[i].element))
  for (const type of elements) {
    api.addDebuff(
      {
        key: 'dahlia:weak:' + type,
        scope: 'aoe',
        stat: 'weak_' + type,
        value: 1,
        duration,
        group: 'dahlia:wilt',
      },
      position,
    )
  }
}

function fixed(api, actor, bar) {
  const extra = (api.shared.extraToughness ??= {})
  const parts = (extra[actor] ??= [])
  parts.push({ ...bar, fixed: true, ignoreWeaknessRatio: 1 })
}

function followUp(api) {
  const s = api.skillOf('talent')
  const [mult, base, sb] = s.params
  const n = base + (api.eidolon >= 4 ? 5 : 0)
  const hit = { scaling: 'atk', dmgType: 'fua', element: 'Fire', target: 'random', mult }
  const parts = Array.from({ length: n }, () => ({ random: s.toughness.main, hits: [hit] }))
  const c = api.custom
  c.lastFollow = api.unit.turns
  if (c.followUps++ % 2 === 0) api.gainSP(1)
  if (api.eidolon >= 6) for (const i of c.dancers) api.advance(0.2, i)
  api.addBuff({ key: 'dahlia:fua', stat: 'superBreak', value: sb })
  api.cast(
    { ...s, slot: 'fua', energyGain: n * s.energyGain, hits: [hit], toughness: { parts } },
    { code: 'F' },
  )
  api.removeBuff('dahlia:fua')
}

export const override = {
  name: 'The Dahlia',
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'talent').hits = []
    // Damage is a single pool distributed evenly, toughness remains AoE.
    skillBySlot(kit, 'ult').hits = [{ param: 0, target: 'single' }]
    return kit
  },
  hooks: {
    resolveCast(api) {
      if (api.skill.slot !== 'ult' || api.ctx.enemyCount === 1) return
      const hits = api.skill.hits.map((h) => ({ ...h, target: 'aoe', mult: h.mult / api.ctx.enemyCount }))
      return { ...api.skill, hits }
    },
    onBattleStart(api) {
      const c = api.custom
      const [, , , initial, conversion] = api.skillOf('talent').params
      c.partner = partner(api)
      c.dancers = c.partner >= 0 ? [api.index, c.partner] : [api.index]
      c.followUps = 0
      c.fire = {}
      if (api.eidolon >= 1) c.e1Spent = Array(api.ctx.enemyCount).fill(false)
      api.gainEnergy(initial, api.index, { regen: true })
      api.addBuff(
        { key: 'dahlia:dance', stat: 'superBreak', value: conversion },
        api.eidolon >= 1 ? 'team' : c.dancers,
      )
      if (api.eidolon >= 1) api.addBuff({ key: 'dahlia:e1', stat: 'superBreak', value: 0.4 }, c.dancers)
      if (api.eidolon >= 6) api.addBuff({ key: 'dahlia:e6', stat: 'breakEffect', value: 1.5 }, c.dancers)
      const p = cone(api, '23050')
      if (p) api.addBuff({ key: 'dahlia:cone', stat: 'dmgBonus_break', value: p[1] }, c.dancers)
      if (api.eidolon >= 2) {
        api.addDebuff({ key: 'dahlia:e2', stat: 'resShred', value: 0.2, persist: true })
        wilt(api, 3)
      }
      share(api, 1)
      if (api.ctx.opts.techniques) zone(api)
    },
    onReinforcement(api) {
      if (api.eidolon >= 1) api.custom.e1Spent[api.position] = false
      if (api.eidolon >= 2) wilt(api, 3, api.position)
    },
    onRestored: refresh,
    onShielded: refresh,
    onWeakness(api, { source, scope }) {
      const c = api.custom
      api.addBuff({ key: 'dahlia:speed', stat: 'spdPct', value: 0.3, duration: 2 }, source)
      if (source === api.index && cone(api, '23050') && !c.refunded) {
        c.refunded = true
        api.gainSP(1)
      }
      if (
        api.state._replacing ||
        !api.state._depth ||
        api.ctx.members[source].element !== 'Fire' ||
        c.fire?.[source]
      )
        return
      // Count each affected target once, even when Wilt implants two types.
      c.fire[source] = true
      fixed(api, source, scope === 'aoe' ? { aoe: 60 } : { main: 60, adjacent: scope === 'blast' ? 60 : 0 })
    },
    onAnyActionStart(api) {
      if (!api.isAttack || !api.custom.dancers) return
      const c = api.custom
      if (api.skill.slot === 'technique' && api.ctx.opts.techniques) {
        api.addBuff(
          { key: 'dahlia:tech', stat: 'superBreak', value: api.skillOf('technique').params[1] },
          api.actor,
        )
      }
      if (api.eidolon >= 1 && c.dancers.includes(api.actor)) {
        for (const position of attackPositions(api)) {
          if (c.e1Spent[position]) continue
          const amount = Math.min(900, Math.max(30, 0.25 * api.ctx.foes[position].toughness))
          c.e1Spent[position] = true
          fixed(api, api.actor, position ? { position, other: amount } : { main: amount })
        }
      }
    },
    onAnyAction(api) {
      if (!api.custom.fire) return
      const source = api.actor
      if (api.custom.fire[source] && api.isAttack) {
        // Once per attack. The recipient's current gauge caps the refund.
        // https://www.taptap.cn/moment/752824785339156606
        const max = api.ctx.members[source].energyMax
        const missing = max * 0.5 - api.state.units[source].energy
        if (missing > 0) api.gainEnergy(Math.min(max * 0.1, missing), source)
      }
      delete api.custom.fire[source]
      if (api.shared.extraToughness) delete api.shared.extraToughness[source]
      if (api.skill.slot === 'technique') {
        api.removeBuff('dahlia:tech', source)
      }
    },
    onHit(api) {
      if (api.eidolon >= 4 && api.hit.dmgType === 'fua') {
        // An unsampled bounce averages the entire formation. In a trial
        // only the rolled position receives or refreshes the vulnerability.
        api.addDebuff(
          { key: 'dahlia:e4', stat: 'vuln', value: 0.12, duration: 2, scope: 'aoe' },
          api.hit.position,
        )
      }
    },
    onAttackResolved(api) {
      if (api.actor === api.custom.partner && api.custom.lastFollow !== api.unit.turns) followUp(api)
    },
    onAction(api) {
      if (api.phase !== 'before') return
      if (api.skill.slot === 'skill') zone(api)
      if (api.skill.slot === 'ult') {
        api.custom.refunded = false
        wilt(api, api.skill.params[1])
      }
    },
  },
}
