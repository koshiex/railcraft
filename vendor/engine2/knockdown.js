// Resolve the whole attack, including redirected HP loss, before assigning
// scarce saves. A single Matrix charge can protect several recipients.
// Own talents precede party protection. Ties between team sources use
// party order. A shared save with a limited count uses left-to-right seats.
// https://news.17173.com/z/xqtd/content/03212024/144428185.shtml
// https://www.ghzs666.com/bbs/thread-214227
import { updateLimit } from './hp-limit.js'
import { protectByNetherwing, protectByCocoon } from './cocoon.js'
import { character, restore } from './health.js'
import { incapacitated } from './enemy-effects.js'

function cleanseOnReturn(api) {
  const c = api.custom
  delete c.cocoon
  delete c.threats
  updateLimit(c)
  delete c.samBurn
  delete c.windShear
  delete c.debuffOrder
  for (const b of [...api.unit.buffs]) if (b.key?.startsWith('incoming:')) api.removeBuff(b.key)
}

function heal(target, fraction) {
  const t = character(target)
  t.pool.hpRatio = 0
  // HealHP with Healer = owner, based on their own Max HP.
  restore(target, t, fraction * t.max)
}

function save(target, hit, source, apply) {
  const before = target.unit.energy
  cleanseOnReturn(target)
  apply()
  const change = target.unit.energy - before
  const hpRatio = target.custom.hpRatio
  hit.rescue = { source, hpRatio, hp: hpRatio * target.stats().hp, ...(change > 0 ? { energy: change } : {}) }
}
function personal(target, hit) {
  const { member, custom } = target
  const id = member.charId
  if (id === '1104' && !custom.stoodUp) {
    save(target, hit, id, () => {
      custom.stoodUp = true
      // Gepard uses SetHP. This cannot trigger a healing event or Newbud.
      custom.hpRatio = Math.min(
        custom.hpLimit ?? 1,
        target.skillOf('talent').params[0] + (target.eidolon >= 6 ? 0.5 : 0),
      )
      target.gainEnergy(member.energyMax)
      if (target.eidolon >= 6) target.advance(1)
    })
  }
  if (id === '1404' && custom.vendetta) {
    save(target, hit, id, () => {
      heal(target, target.skillOf('talent').params[4])
      if (custom.revives > 0) custom.revives--
      else {
        custom.vendetta = false
        custom.charge = 0
        for (const key of ['mydei:vendetta', 'mydei:def', 'mydei:e2', 'mydei:e4']) target.removeBuff(key)
      }
    })
  }
}

function help(api, victims) {
  const { custom, member, eidolon } = api
  const id = member.charId
  const prior = custom.saves ?? 0
  if (id === '1208' && eidolon >= 2 && !prior && api.getBuff('fu:hp')) {
    for (const { target, hit } of victims)
      if (!hit.rescue) {
        save(target, hit, id, () => heal(target, 0.7))
        custom.saves = 1
      }
  } else if (id === '1217' && eidolon >= 2) {
    for (const { target, hit } of victims)
      if (!hit.rescue && custom.turns > 0 && (custom.saves ?? 0) < 2) {
        save(target, hit, id, () => heal(target, 0.5))
        custom.saves = (custom.saves ?? 0) + 1
        if (!--custom.turns) {
          api.removeBuff('huohuo:spd', 'team')
          api.removeBuff('huohuo:heal')
        }
      }
  } else if (
    id === '1211' &&
    !incapacitated(custom, api.unit) &&
    !victims.some((v) => v.hit.charId === id && !v.hit.rescue)
  ) {
    const p = api.skillOf('talent').params
    for (const { target, hit } of victims)
      if (!hit.rescue && hit.charId !== id && (custom.saves ?? 0) < (eidolon >= 6 ? 2 : 1)) {
        save(target, hit, id, () => {
          const t = character(target)
          t.pool.hpRatio = 0
          restore(api, t, api.stats().hp * p[2] + p[3])
        })
        custom.saves = (custom.saves ?? 0) + 1
      }
  }
}
export function resolveKnockdowns(api, hits) {
  if (!hits.some((h) => h.damage?.lethal && !h.owner)) return
  const victims = []
  for (const m of api.ctx.members) {
    const hit = hits.find((h) => h.charId === m.charId && !h.owner && h.damage?.lethal)
    if (!hit) continue
    const target = api.forUnit(m.idx)
    // A transformation may intercept a mortal hit before entering
    // the revival queue. Other team members are absent in this state.
    if (!hit.damage.cocoonExpired && m.hooks.onMortalHit?.(target)) {
      const hpRatio = target.custom.hpRatio
      hit.rescue = { source: m.charId, hpRatio, hp: hpRatio * target.stats().hp }
    }
    victims.push({ target, hit })
  }
  protectByNetherwing(api, victims)
  for (const { target, hit } of victims) if (!hit.rescue) personal(target, hit)
  for (const m of api.ctx.members)
    if (['1208', '1217', '1211'].includes(m.charId)) help(api.forUnit(m.idx), victims)
  protectByCocoon(api, victims)
  for (const { target, hit } of victims)
    if (!hit.rescue) {
      target.unit.custom.received.firstLethal ??= api.state.av
      if (api.ctx.battle.stopOnLethal) api.state.shared.stoppedAt ??= api.state.av
    }
}
