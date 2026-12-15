// https://www.prydwen.gg/star-rail/characters/mydei
import { relicBonuses, skillParams } from '../effects.js'
import { incapacitated } from '../enemy-effects.js'
import { character, consumeHp, restore, killingBlow } from '../health.js'
import { clearEidolons, clearTraces, skillById, skillBySlot } from './_util.js'
import { consumeAttackBuffs } from './1205_blade.js'
import { cone } from './_memory.js'

function heal(api, fraction) {
  const owner = character(api)
  restore(api, owner, owner.max * fraction)
}

function enter(api) {
  const c = api.custom
  const t = api.skillOf('talent').params
  c.vendetta = true
  api.addBuff({ key: 'mydei:vendetta', stat: 'hp', value: t[3] * api.stats().hp, label: 'Вендетта' })
  api.addBuff({ key: 'mydei:def', stat: 'def', value: -api.stats().def })
  if (api.eidolon >= 2) api.addBuff({ key: 'mydei:e2', stat: 'defIgnore', value: 0.15 })
  if (api.eidolon >= 4) api.addBuff({ key: 'mydei:e4', stat: 'critDmg', value: 0.3 })
  heal(api, t[0])
  api.advance(1)
}

function add(api, amount) {
  const c = api.custom
  if (!c.striking) c.charge = Math.min(200, c.charge + amount)
}

function godslayer(api, ode = 0) {
  const c = api.custom
  const s = api.skillOf('godslayer')
  c.striking = true
  if (ode) api.addBuff({ key: 'mydei:ode', stat: 'critDmg', value: ode })
  api.cast({ ...s, slot: 'enhancedSkill', godslayer: true }, { code: 'E++' })
  api.removeBuff('mydei:ode')
  c.striking = false
}

function check(api) {
  const c = api.custom
  if (c.striking || incapacitated(c, api.unit)) return
  if (!c.vendetta && c.charge >= 100 - 1e-8) {
    c.charge = Math.max(0, c.charge - 100)
    enter(api)
  }
  const cost = api.eidolon >= 6 ? 100 : api.skillOf('talent').params[2]
  if (c.vendetta && c.charge >= cost - 1e-8) {
    c.charge = Math.max(0, c.charge - cost)
    godslayer(api)
  }
}

function afterDamage(api, attacked) {
  const c = api.custom
  if (attacked && c.vendetta && api.eidolon >= 4 && !killingBlow(api)) heal(api, 0.1)
  check(api)
  c.healed = 0
}

function signature(api) {
  const p = cone(api, '23039')
  if (!p) return
  const hp = api.custom.hpRatio
  consumeHp(api, api.index, p[1])
  const paid = (hp - api.custom.hpRatio) * api.stats().hp
  const value = p[2] + (paid > p[3] + 1e-8 ? p[4] : 0)
  api.addBuff({ key: 'mydei:cone', stat: 'dmgBonus', value })
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) {
      s.effects = []
      s.specials = []
    }
    kit.hpSet = relicBonuses(member.relics).find((r) => r.pieces === 4)?.id
    member.disabledEffects = [
      ...(member.disabledEffects || []),
      'lc:23039:1',
      'lc:23039:2',
      'lc:23009:2',
      'lc:23014:1',
      'lc:23014:2',
      'relic:113:set4:0',
      'relic:122:set4:2',
    ]
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
    // Both tiers share the same skill level. Retain the second one
    // explicitly because the resolved skill map has one entry per slot.
    const s = skillById(kit, '140411')
    const p = [...skillParams(kit, member, s)]
    s.slot = 'godslayer'
    s.params = [p]
    if (member.eidolon >= 1) {
      p[0] += 0.3
      s.hits = [{ param: 0, dmgType: 'skill', scaling: 'hp', target: 'aoe' }]
      s.toughness = { aoe: s.toughness.main }
    }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      const c = api.custom
      const n = Math.max(0, Math.min(40, Math.floor((api.stats().hp - 4000) / 100)))
      const lc = cone(api, '23039')
      Object.assign(c, {
        hpRatio: c.hpRatio ?? 1,
        vendetta: false,
        charge: 0,
        revives: 3,
        healed: 0,
        enemyBonus: n * 0.025,
        incomingBonus: n * 0.0075 + (lc ? lc[5] : 0),
      })
      if (n) api.addBuff({ key: 'mydei:crit', stat: 'critRate', value: n * 0.012 })
    },
    onBattleEntry(api) {
      if (api.eidolon >= 6) enter(api)
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) api.cast('technique', { code: 'T' })
    },
    actions(api) {
      if (api.custom.vendetta) return [{ slot: 'enhancedSkill', code: 'E+' }]
      return api.defaults
    },
    onHpLoss(api, loss) {
      if (loss.target !== api.index) return
      // Passive01Modifier checks the source team of the HP change. A side
      // enemy or a DOT counts too, even during another unit's turn.
      const enemy = loss.enemyDamage
      add(api, (loss.before - loss.after) * 100 * (enemy ? 1 + api.custom.enemyBonus : 1))
    },
    onRestored(api, ev) {
      const c = api.custom
      if (ev.target !== api.index || ev.kind || api.eidolon < 2 || !c.vendetta || c.striking) return
      const charge = Math.min(40 - c.healed, (ev.amount * 40) / api.stats().hp)
      c.healed += charge
      add(api, charge)
    },
    onEnemyAttack(api) {
      if (api.targets.includes(api.index)) afterDamage(api, true)
    },
    onIncomingDot(api) {
      afterDamage(api, false)
    },
    onControlReleased: check,
    onAction(api) {
      const { slot, params: p, godslayer: strong } = api.skill
      const c = api.custom
      if (api.phase === 'after') {
        api.removeBuff('mydei:cone')
        consumeAttackBuffs(api)
        return
      }
      if (slot === 'technique' || slot === 'ult') {
        const duration = slot === 'ult' ? p[3] : p[2]
        api.addDebuff({ key: 'mydei:taunt', stat: 'taunt', scope: 'aoe', value: 1, duration })
        if (slot === 'ult') heal(api, p[2])
        add(api, p[4])
      }
      if (['skill', 'enhancedSkill', 'ult'].includes(slot)) {
        if (slot !== 'ult' && !strong && !api.skill.coup) consumeHp(api, api.index, c.hpRatio * p[2])
        signature(api)
      }
    },
    onActionResolved(api) {
      api.custom.healed = 0
      check(api)
    },
    onOde(api, p) {
      if (api.custom.vendetta) godslayer(api, p[0])
      else api.advance(p[1])
    },
  },
}
