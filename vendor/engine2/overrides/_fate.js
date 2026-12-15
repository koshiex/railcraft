// Helpers for the two Joint Follow-Up pairs. Both contributors deal damage
// with their own equipment. The event is one attack for reactive talents.
import { clearEidolons, levelOf, skillBySlot } from './_util.js'
import { pickParams, relicBonuses } from '../effects.js'

export function cone(api, id) {
  const lc = api.member.member.lightcone
  if (lc?.id === id) return pickParams(api.ctx.data.lightcones[id].params, lc.superimposition)
}

// The initial AoE and bounces have separate toughness damage. The common
// toughness bar uses the expected number of bounces on one target.
export function bounceParts(hits, _n, aoe = 120) {
  return { aoe, parts: hits.map((hit, k) => ({ hits: [hit], ...(k === 0 ? { aoe } : { random: 6 }) })) }
}

export function configureUlt(kit, member, n) {
  const ult = skillBySlot(kit, 'ult')
  const [main, base, count] = ult.params[levelOf(kit, member, ult) - 1]
  const bonus = ult.id === '150903' && member.eidolon >= 6 ? 0.8 : 0
  const hits = Array.from({ length: count + 1 }, (_, idx) => ({
    idx,
    scaling: 'atk',
    dmgType: 'ult',
    element: kit.element,
    target: idx ? 'random' : 'aoe',
    mult: idx ? base + bonus : main,
  }))
  ult.hits = hits.map((h) => ({ ...h, multiplier: h.mult }))
  ult.toughness = bounceParts(hits, n)
}

export function joint(api, partner, ownMult, partnerMult) {
  const rs = api.skillOf('other')
  const hit = { scaling: 'atk', target: 'aoe', element: api.member.element, dmgType: 'fua', mult: ownMult }
  api.cast({ ...rs, slot: 'fua', joint: true, partner, partnerMult, hits: [hit] }, { code: 'F' })
}

function supportSkill(api) {
  const { actor, skill, member } = api
  const other = api.ctx.members[actor]
  if (
    !member.ch.fateSets.includes('126') ||
    actor === api.index ||
    api.isAttack ||
    !['skill', 'ult'].includes(skill.slot)
  )
    return
  if (
    other.allyTarget === api.index ||
    (other.ch.skills.find((s) => s.id === skill.id)?.tag === 'Support' && skill.slot === 'ult')
  ) {
    api.custom.help = Math.min(2, (api.custom.help || 0) + 1)
  }
}

function gear(api) {
  const { skill, member, custom: c } = api
  const sets = member.ch.fateSets
  const before = api.phase === 'before'
  if (skill.joint && before) {
    const { partner, partnerMult } = skill
    const el = api.ctx.members[partner].element
    api.dealAs(
      partner,
      { scaling: 'atk', target: 'aoe', dmgType: 'fua', mult: partnerMult, element: el },
      'Совместная бонус-атака',
      api.entry,
    )
  }
  if (skill.slot === 'ult') {
    if (before && c.help === 2) {
      c.help = 0
      api.addBuff({ key: 'fate:waves', stat: 'atkPct', value: 0.48, duration: 1 })
    }
    if (!before && sets.includes('122')) c.scholar = true
    const king = cone(api, '23062')
    if (king) {
      if (before) {
        const spent = skill.ultCost ?? member.energyMax
        api.addBuff({ key: 'fate:king:ult', stat: 'dmgBonus_ult', value: Math.min(king[5], king[2] * spent) })
        court(api, king)
      } else api.removeBuff('fate:king:ult')
    }
    const crown = cone(api, '23045')
    if (crown) {
      const full = member.energyMax >= crown[2]
      if (before)
        api.addBuff({
          key: 'fate:coronation',
          stat: 'atkPct',
          value: crown[5] + (full ? crown[1] : 0),
          duration: crown[3],
        })
      else if (full) api.gainEnergy(member.energyMax * crown[4])
    }
  }
  if (['skill', 'enhancedSkill'].includes(skill.slot)) {
    if (c.scholar) {
      if (before) api.addBuff({ key: 'fate:scholar', stat: 'dmgBonus_skill', value: 0.25 })
      else {
        api.removeBuff('fate:scholar')
        c.scholar = false
      }
    }
    const ideal = cone(api, '23046')
    if (ideal && !before)
      api.addBuff({ key: 'fate:ideal', stat: 'atkPct', value: ideal[3], maxStacks: ideal[4] })
  }
}

function court(api, p) {
  api.addBuff(
    { key: 'fate:king:team', stat: 'critDmg', value: p[4], duration: p[3], tickOnCaster: true },
    'team',
  )
}

function spend(api) {
  const { actor, amount, custom: c } = api
  if (amount >= 0 || !api.state.units[actor].inTurn) return
  c.spent ??= {}
  c.spent[actor] = (c.spent[actor] || 0) - amount
  if (actor === api.index && c.spent[actor] >= 3 && api.member.ch.fateSets.includes('324')) {
    api.addBuff({ key: 'fate:324', stat: 'critDmg', value: 0.32, duration: 3 })
  }
  const p = cone(api, '23061')
  if (p && c.spent[actor] >= p[2]) {
    api.addBuff({
      key: 'fate:stars:skill',
      stat: 'dmgBonus_skill',
      value: p[1],
      duration: p[3],
      tickOnCaster: true,
    })
    api.addBuff(
      { key: 'fate:stars:def', stat: 'defIgnore', value: p[4], duration: p[3], tickOnCaster: true },
      'team',
    )
  }
}

export function fate({ patchKit, hooks }) {
  return {
    patchKit(kit, member, ctx) {
      clearEidolons(kit)
      for (const t of kit.traces) t.effects = t.effects.filter((e) => e.stat === 'spMax')
      for (const s of kit.skills) {
        s.effects = []
        s.specials = []
        if (['talent', 'other'].includes(s.slot)) s.hits = []
        if (s.slot === 'technique' && s.hits.length) s.hits[0].dmgType = 'technique'
        if (s.slot === 'other') {
          s.defaultLevel = levelOf(kit, member, s, 'talent')
          s.maxLevel = s.params.length
        }
      }
      kit.fateSets = relicBonuses(member.relics)
        .filter((r) => r.pieces === (Number(r.id) > 300 ? 2 : 4))
        .map((r) => r.id)
      member.disabledEffects = [
        ...(member.disabledEffects || []),
        'lc:23045:1',
        'lc:23045:2',
        'lc:23046:1',
        'lc:23046:2',
        'lc:23061:1',
        'lc:23061:2',
        'lc:23062:2',
        'lc:23062:3',
        'relic:126:set4:0',
        'relic:328:set2:0',
        'relic:324:set2:1',
        'relic:122:set4:2',
      ]
      patchKit?.(kit, member, ctx)
      return kit
    },
    hooks: {
      ...hooks,
      onBattleStart(api) {
        if (api.member.ch.fateSets.includes('328')) {
          const value = Math.min(0.32, Math.max(0, api.member.energyMax - 200) * 0.002)
          if (value) api.addBuff({ key: 'fate:328', stat: 'dmgBonus', value })
        }
        const king = cone(api, '23062')
        if (king) court(api, king)
        const ideal = cone(api, '23046')
        if (ideal && api.ctx.battle.maxSP >= ideal[1])
          api.addBuff({ key: 'fate:hell', stat: 'atkPct', value: ideal[2] })
        hooks.onBattleStart?.(api)
      },
      onAction(api) {
        gear(api)
        hooks.onAction?.(api)
      },
      onAnyActionStart(api) {
        supportSkill(api)
        hooks.onAnyActionStart?.(api)
      },
      onSPChange(api) {
        spend(api)
        hooks.onSPChange?.(api)
      },
      onAnyTurnEnd(api) {
        if (api.custom.spent) api.custom.spent[api.actor] = 0
        hooks.onAnyTurnEnd?.(api)
      },
    },
  }
}
