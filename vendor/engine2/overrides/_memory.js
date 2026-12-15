// https://hsr.keqingmains.com/misc/memosprite-mechanics/
// Keep action state on the search branch, not on the shared character kit.
import { freeControl } from '../enemy-effects.js'
import { recipient } from '../recipients.js'
import { drainSprite, party, restore } from '../health.js'
export { party, restore }
import { relicBonuses, skillParams } from '../effects.js'
import { clearEidolons, clearTraces } from './_util.js'
import { consumeHp } from '../health.js'
import { spriteSpeed } from '../relic-events.js'
import { livingBounce } from '../bounces.js'

export function prepare(kit, member, active) {
  clearEidolons(kit)
  clearTraces(kit)
  for (const skill of kit.skills) skill.effects = []
  // Auto-casting the first parsed memo hit after each player turn ignores
  // summons, independent SPD, Charge and disappearances.
  kit.memorySet = relicBonuses(member.relics).find((r) => r.pieces === 4)?.id
  kit.memory = {}
  for (const skill of kit.memosprite.skills) {
    const id = Number(skill.id.slice(-2))
    const slot = active.includes(id) ? 'memo' : 'memoTalent'
    kit.memory[id] = skillParams(kit, member, { ...skill, slot })
    skill.hits = []
    skill.effects = []
  }
  return kit
}

export function cone(api, id) {
  const lc = api.member.member.lightcone
  if (String(lc?.id) === id) return api.ctx.data.lightcones[id].params[(lc.superimposition || 1) - 1]
}

// Equip37, 23052. Blank and Verse are two halos on the sprite.
// ReplaceByCaster keeps different wearers independent. Once the second
// half is unlocked, the first changes potency without a new application.
export function thisLove(api, p, attack) {
  const key = 'cy:blank:' + api.index
  const verse = 'cy:verse:' + api.index
  const blank = api.enemy().debuffs.find((b) => b.key === key)
  const crit = api.getBuff(verse)
  if (attack ? crit : blank) return
  const factor = blank || crit ? 1 + p[3] : 1
  if (attack || crit)
    api.addBuff({ key: verse, stat: 'critDmg', value: p[1] * factor, label: 'Строфа' }, 'team')
  if (blank) blank.value = p[2] * factor
  else if (!attack)
    api.addDebuff({ key, stat: 'vuln', value: p[2] * factor, label: 'Чистый лист', persist: true })
}

export function endThisLove(api) {
  api.removeBuff('cy:verse:' + api.index, 'team')
  api.removeBuff('cy:blank:' + api.index, 'enemy')
}

function wearing(api, id) {
  return String(api.member.ch.memorySet) === id
}

export function recall(api) {
  if (api.custom.sprite) freeControl(recipient(api, api.index + 4))
}

export function summon(api, kind, pct, flat = 0, hpRatio = 1) {
  const en = api.state.enemy
  if (!api.custom.sprite && en.zandarSwitches % 2 === 0) en.zandarCount++
  api.custom.sprite = { kind, pct, flat, hpRatio }
  spriteSpeed(api)
  api.member.hooks.onSummonSprite?.(api)
  if (wearing(api, '123'))
    api.addBuff({ key: 'hero:spd', stat: 'spdPct', value: 0.06, label: 'Песнь триумфа' })
}

export function dismiss(api) {
  const en = api.state.enemy
  if (api.custom.sprite && en.zandarSwitches % 2 === 1) en.zandarCount++
  api.custom.sprite = null
  spriteSpeed(api)
  api.removeBuff('hero:spd')
  api.member.hooks.onDismissSprite?.(api)
}

export function spriteAttack(api) {
  if (wearing(api, '123')) {
    api.addBuff({ key: 'hero:crit', stat: 'critDmg', value: 0.3, duration: 2, label: 'Песнь триумфа' })
  }
}

export function memoAction(api, name, hits, energyGain, toughness, tag) {
  if (hits.length) spriteAttack(api)
  const normalized = hits.map((h, idx) => ({
    idx,
    scaling: 'hp',
    count: 1,
    target: 'single',
    element: api.member.element,
    dmgType: 'memo',
    ...h,
  }))
  // A later part can hit an enemy already broken by the earlier part.
  const reduction = Array.isArray(toughness)
    ? {
        parts: normalized.flatMap((hit, i) => {
          const bar = toughness[i]
          if (api.ctx.enemyCfg.reinforcements && hit.target === 'random' && bar.random)
            return Array.from(
              { length: hit.count },
              () => (owner) => livingBounce(owner, hit, bar.random / hit.count),
            )
          return [{ ...bar, hits: [hit] }]
        }),
      }
    : toughness
  return api.cast(
    {
      id: api.member.charId + ':' + tag,
      slot: 'memo',
      name,
      tag,
      hits: normalized,
      params: [],
      specials: [],
      energyGain,
      spGain: 0,
      spCost: 0,
      toughness: reduction,
    },
    { code: 'M' },
  )
}

export function spirit(api) {
  return party(api).find((t) => t.i === api.index && !!t.kind)
}

// True damage cannot generate more true damage in teams with both
// Cyrene's Zone and Mem's Support.
export function directDamage(entry) {
  const fixed = entry.hits.reduce((sum, h) => sum + (h.type === 'true' ? h.dmg : 0), 0)
  return Math.max(0, entry.damage - fixed)
}

// Mem and Cyrene mirror the damage received by each enemy. Preserve the
// actual split (including rolled crits) in one non-recursive True component.
export function mirrorDamage(api, mult, label, eligible) {
  const amounts = Array(api.ctx.enemyCount).fill(0)
  let ref = 0
  for (const h of api.entry.hits) {
    if (h.type === 'true' || !h.dmg || (eligible && !eligible(h))) continue
    ref += h.dmg
    if (h.positions) {
      for (const [j, p] of h.positions.entries()) amounts[p] += h.dmg * h.portions[j]
    } else amounts[h.position ?? 0] += h.dmg
  }
  if (!ref) return
  const positions = amounts.flatMap((n, p) => (n > 0 ? [p] : []))
  const distribution =
    positions.length === 1
      ? { position: positions[0] }
      : { positions, spread: positions.map((p) => amounts[p] / ref) }
  api.dealAs(api.actor, { scaling: 'true', dmgType: 'true', mult, ref, ...distribution }, label, api.entry)
}

export { drainSprite }

export function drainParty(api, fraction, exclude, floor = 0) {
  let total = 0
  for (const t of party(api)) {
    const before = t.pool.hpRatio ?? 1
    if (t.kind) {
      if (t.kind !== exclude)
        total += drainSprite(api, t, Math.min(before * fraction, Math.max(0, before - floor / t.max)))
    } else {
      consumeHp(api, t.i, before * fraction)
      total += (before - (t.pool.hpRatio ?? 1)) * t.max
    }
  }
  return total
}
