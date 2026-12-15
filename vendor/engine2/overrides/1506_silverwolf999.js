// https://www.prydwen.gg/star-rail/characters/silver-wolf-lv-999
// https://wikiwiki.jp/star-rail/銀狼LV.999 (610% base, 701.5%/793% with MMR)
import { livingBounce, canBreakDuring } from '../bounces.js'
import { check } from '../random.js'
import { affectedPositions } from '../targets.js'
import { highestHP } from './_erudition.js'
import { ELEMENTS } from '../stats.js'
import { composeHooks, paramsOf, skillBySlot } from './_util.js'
import { ascension, commonHooks, cone, elationHit, extraAction, gainJoke, prepareKit } from './_elation.js'

function refresh(api) {
  const c = api.custom
  const tier = ascension(api)
  const talent = api.skillOf('talent').params
  const speed = api.stats().spd
  const value = speed < 160 ? 0 : 0.5 + 0.02 * Math.min(100, Math.floor(speed - 160))
  api.addBuff({ key: 'sw999:speed', stat: 'elation', value })
  c.resourceMax = tier?.[0] ?? talent[0] + talent[1]
  c.hidden = Math.min(c.hidden, c.resourceMax)
  const baseCrit = api.stats().critRate - (api.getBuff('sw999:hidden')?.value || 0)
  // A whole point finishes the CRIT Rate cap. Only subsequent points grant CD.
  const required = Math.ceil((1 - baseCrit) / talent[3] - 1e-9)
  const used = Math.min(c.hidden, Math.max(0, required))
  api.addBuff({ key: 'sw999:hidden', stat: 'critRate', value: used * talent[3] })
  api.addBuff({ key: 'sw999:crit', stat: 'critDmg', value: (c.hidden - used) * talent[5] + (tier?.[2] || 0) })
  api.setEnergy(c.hidden)
}

function gainHidden(api, n) {
  const c = api.custom
  const before = c.hidden
  c.hidden += n
  refresh(api)
  if (!c.stance || api.eidolon < 2) return
  c.increment += c.hidden - before
  while (c.increment >= 120) {
    c.increment -= 120
    c.left++
    extraAction(api, api.index)
  }
}

function resetBoxes(api) {
  api.custom.boxChance = 1
  api.custom.credit = 0.5
}

function living(api) {
  const positions = affectedPositions(api.ctx.enemyCount, 'aoe')
  return api.ctx.enemyCfg.reinforcements ? positions.filter((p) => !api.enemy(p).defeat) : positions
}

function split(hit, positions) {
  return { ...hit, mult: hit.mult / positions.length, target: 'aoe', positions }
}

function box(api, entry, factor = 1) {
  const c = api.custom
  const p = api.skillOf('ult').params
  const positions = living(api)
  if (!positions.length) {
    c.deferred = (c.deferred ?? 0) + 1
    return
  }
  const d = api.deal(split(elationHit(p[2] * factor, c.gr), positions), 'Ящик с припасами', entry)
  // Balanced deterministic rewards for comparisons. Actual weapon odds
  // depend on SP and MMR and are not part of the public skill parameters.
  const reward = c.boxes++ % 3
  if (reward === 0) {
    const position = highestHP(api)
    if (position != null)
      api.deal({ scaling: 'true', dmgType: 'true', mult: p[4], ref: d, position }, 'Меч', entry)
  } else if (reward === 1) api.gainSP(p[6])
  else gainJoke(api, p[5])
}

function spend(api, entry = api.entry) {
  const c = api.custom
  if (!c.stance || !c.gr) return
  // Expected mode uses a fixed representative roll. In a sampled battle
  // each SP makes an independent check at the current chance.
  if (api.state.rng) {
    if (!check(api, 'sw999:box', c.boxChance, entry)) return
  } else {
    c.credit += c.boxChance
    if (c.credit < 1) return
    c.credit--
  }
  c.boxChance *= api.skillOf('ult').params[3]
  box(api)
}

function extendBuffs(api) {
  for (const buff of api.unit.buffs) if (buff.remaining != null) buff.remaining++
  for (const batch of api.custom.batches) batch.end++
}

function enter(api) {
  const c = api.custom
  c.stance = true
  c.left = api.skillOf('talent').params[4]
  c.increment = c.hidden
  resetBoxes(api)
  api.advance(1)
  if (api.eidolon >= 1) api.addDebuff({ key: 'sw999:e1', stat: 'vuln', value: 0.2, persist: true })
  if (api.eidolon >= 2) extendBuffs(api)
  gainHidden(api, 20)
  const p = cone(api, '23057')
  if (p && !c.cooldown) {
    c.cooldown = p[3]
    gainJoke(api, p[2])
  }
}

function enhanced(api) {
  const skill = api.skillOf('enhancedBasic')
  const [bounce, , count, finish, boxes, threshold, cap, step] = skill.params
  const c = api.custom
  const v = (c.volley ??= {
    used: 0,
    opened: 0,
    factor: 1 + Math.min(cap, Math.floor(c.hidden / threshold)) * step,
  })
  const hit = elationHit((bounce / count) * v.factor, c.gr, 'random')
  const final = elationHit(finish * v.factor, c.gr, 'aoe')
  if (!c.gr) {
    for (const h of [hit, final]) Object.assign(h, { scaling: 'atk', dmgType: 'basic' })
  }
  // No public frame indices for the three interruptions. Divide into
  // four equal groups. Keep explicit impacts for sampled targets, lethal
  // hits and breaks. A continuation consumes only the remaining impacts.
  const exact = api.state.rng || api.ctx.enemyCfg.reinforcements || canBreakDuring(api, 0, 30)
  const parts = []
  let cursor = v.used
  for (let n = v.opened; n <= boxes; n++) {
    const end = Math.round((count * (n + 1)) / (boxes + 1))
    if (end > cursor) {
      const size = exact ? 1 : end - cursor
      const part = (a, entry) => {
        const volley = a.custom.volley
        const bar = exact
          ? livingBounce(a, hit, 30 / count)
          : { random: (30 * size) / count, hits: [{ ...hit, count: size }] }
        if (!bar.hits) return { stop: true }
        volley.used += size
        entry.volley.last = volley.used
        return bar
      }
      for (; cursor < end; cursor += size) parts.push(part)
    }
    if (n < boxes)
      parts.push((a, entry) => {
        if (!living(a).length) return { stop: true }
        const volley = a.custom.volley
        volley.opened++
        entry.volley.boxes++
        box(a, entry, volley.factor)
        return {}
      })
  }
  parts.push((a, entry) => {
    const positions = living(a)
    if (!positions.length) return { stop: true }
    entry.volley.final = true
    return { random: 30 * positions.length, positions, hits: [split(final, positions)] }
  })
  api.cast(
    { ...skill, hits: [{ ...hit, count: count - v.used }, final], toughness: { parts } },
    { code: 'A+' },
  )
}

function finishEnhanced(api) {
  const c = api.custom
  if (api.eidolon >= 6) api.removeBuff('sw999:e6')
  if (!api.entry.volley.final) {
    if (!c.volley.extended) {
      extendBuffs(api)
      c.volley.extended = true
    }
    extraAction(api, api.index, { continuation: true })
    return
  }
  delete c.volley
  if (--c.left > 0) return
  c.stance = false
  c.hidden = api.eidolon >= 1 ? Math.floor(c.hidden * 0.2) : 0
  if (api.eidolon >= 1) api.removeBuff('sw999:e1', 'enemy')
  refresh(api)
}

function absoluteWeakness(api) {
  if (api.eidolon >= 6) {
    for (const element of ELEMENTS) {
      api.addDebuff({
        key: 'sw999:weak:' + element,
        stat: 'weak_' + element,
        value: 1,
        scope: 'aoe',
        persist: true,
      })
      for (const [position, foe] of api.ctx.foes.entries()) {
        const res = foe.cfg.res?.[element] ?? 0.2
        api.addDebuff(
          {
            key: 'sw999:res:' + element,
            stat: 'resShred_' + element,
            value: res || 0.2,
            persist: true,
          },
          position,
        )
      }
    }
  }
}

export const override = {
  name: 'Silver Wolf LV.999',
  patchKit(kit, member) {
    prepareKit(kit, member)
    // Reserve room for overflow in receipts. The live cap is 300/360/999,
    // while the actual Ultimate cost remains the Talent's 60 MMR.
    kit.energyMax = kit._ascension[1][0]
    kit._demo = paramsOf(kit, member, '150621', 'elation')
    skillBySlot(kit, 'ult').hits = []
    skillBySlot(kit, 'elation').hits = []
    return kit
  },
  hooks: composeHooks(commonHooks, {
    onBattleStart(api) {
      const c = api.custom
      c.hidden = c.left = c.boxes = c.cooldown = 0
      c.stance = false
      api.setEnergy(0)
      const p = cone(api, '23057')
      if (p) api.addBuff({ key: 'sw999:cone', stat: 'defIgnore_elation', value: p[1] })
      absoluteWeakness(api)
    },
    onWaveStart: absoluteWeakness,
    onWaveReady(api) {
      if (api.ctx.opts.techniques) api.member.hooks.openingTechnique(api)
    },
    openingTechnique(api) {
      const skill = api.skillOf('technique')
      const hit = split(elationHit(api.skillOf('ult').params[2], skill.params[0]), living(api))
      api.cast({ ...skill, hits: [hit] }, { code: 'T', noSP: true })
    },
    refreshElation: refresh,
    onPunchline: gainHidden,
    onBanger(api, n) {
      const tier = ascension(api)
      if (tier) gainHidden(api, Math.floor(n * tier[1]))
    },
    onMoment(api, moment) {
      const skill = api.skillOf('elation')
      const { counted } = moment
      const bonus = counted >= 40 ? 40 : counted >= 20 ? 20 : 0
      if (api.custom.stance) {
        const [mult, count] = api.member.ch._demo
        const hits = [
          elationHit(mult * moment.boost, api.eidolon >= 4 ? counted * 6 : counted, 'random', count),
        ]
        api.cast({ ...skill, bonus, hits, toughness: { parts: [{ random: 30 * count, hits }] } })
        resetBoxes(api)
      } else {
        api.cast({ ...skill, bonus: bonus + skill.params[0] })
      }
    },
    onSpend: spend,
    onGaugeReset: refresh,
    onActionResolved(api) {
      if (!api.custom.deferred || !living(api).length) return
      const pending = api.custom.deferred
      api.custom.deferred = 0
      for (let i = 0; i < pending; i++) box(api)
    },
    onAnyActionStart(api) {
      for (let i = 0; i < api.spCost; i++) spend(api)
    },
    ultReady(api) {
      return !api.custom.stance && api.custom.hidden >= api.skillOf('talent').params[0]
    },
    actions(api) {
      if (api.custom.stance) return [{ code: 'A+', run: enhanced }]
    },
    onAction(api) {
      const c = api.custom
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'skill') gainJoke(api, params[1])
        if (slot === 'enhancedBasic' && c.volley) {
          const last = c.volley.used
          api.entry.volley = { first: last + 1, last, boxes: 0, final: false }
          if (api.eidolon >= 6) api.addBuff({ key: 'sw999:e6', stat: 'amplification', value: 0.5 })
        }
        return
      }
      if (slot === 'ult') enter(api)
      if (slot === 'elation' && api.skill.bonus) gainHidden(api, api.skill.bonus)
      if (slot === 'technique') gainJoke(api, api.skillOf('ult').params[5])
      const basic = slot === 'basic' || slot === 'enhancedBasic'
      if (basic && c.cooldown && (!c.volley || api.entry.volley?.final)) c.cooldown--
      if (c.gr && (basic || slot === 'skill')) {
        const target = slot === 'basic' ? 'single' : 'aoe'
        const positions = target === 'single' ? [0] : living(api)
        const hit = elationHit(api.skillOf('talent').params[2], c.gr, target)
        if (positions.length) api.deal({ ...hit, positions }, 'Бонус таланта', api.entry)
      }
      if (slot === 'enhancedBasic' && c.volley) finishEnhanced(api)
    },
  }),
}
