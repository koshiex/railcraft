// https://www.prydwen.gg/star-rail/characters/ashveil
// https://honkai-star-rail.fandom.com/wiki/Ashveil
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone, hpFraction } from './_erudition.js'
import { incapacitated } from '../enemy-effects.js'

function shadow(api) {
  const p = cone(api, '23056')
  if (!p) return
  api.addBuff({ key: 'ash:cone', stat: 'atkPct', value: p[3], duration: p[2] })
  api.addBuff({ key: 'ash:raven', stat: 'vuln', value: p[4], duration: p[2], tickOnCaster: true }, 'team')
}

function gluttony(api, n) {
  const c = api.custom
  const cap = api.eidolon >= 2 ? 18 : api.skillOf('talent').params[5]
  const next = Math.min(cap, c.gluttony + n)
  if (api.eidolon >= 6 && next > c.gluttony) {
    c.gained = Math.min(30, c.gained + next - c.gluttony)
    api.addBuff({ key: 'ash:e6', stat: 'dmgBonus', value: 0.04 * c.gained })
  }
  c.gluttony = next
  api.addBuff({ key: 'ash:gluttony', stat: 'dmgBonus_fua', value: 0.8 + 0.1 * next, label: 'Обжорство' })
}

function follow(api, enhanced = false) {
  const t = api.skillOf('talent')
  const q = api.skillOf('ult').params
  const hit = { ...t.hits[0], trigger: undefined }
  const hits = [hit]
  const toughness = { ...t.toughness }
  if (enhanced) {
    // One attack. Extra bites do not grant energy or reduce Toughness.
    // The bonus reads the stacks before each batch of four is consumed.
    const extra = Math.floor(api.custom.gluttony / q[2])
    api.custom.spent = q[2] * extra
    toughness.parts = [{ main: t.toughness.main, hits }]
    for (let n = 0; n < extra; n++) {
      toughness.parts.push((a) => {
        if (n) gluttony(a, -q[2])
        return { hits: [{ ...hit, mult: q[3] }] }
      })
    }
  }
  api.cast({ ...t, slot: 'fua', hits, toughness, enhanced }, { code: 'F' })
}

export const override = {
  patchKit(kit) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) {
      s.effects = []
      s.specials = []
    }
    skillBySlot(kit, 'talent').hits[0].trigger = 'bait'
    skillBySlot(kit, 'skill').hits = [{ param: 0 }, { param: 1 }]
    skillBySlot(kit, 'ult').hits = [{ param: 0 }]
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, {
        charge: api.skillOf('talent').params[0],
        gluttony: 0,
        gained: 0,
        attacks: 0,
      })
      gluttony(api, 0)
      api.addDebuff({
        key: 'ash:bait',
        persist: true,
        stat: 'defShred',
        value: api.skillOf('skill').params[3],
        label: 'Приманка',
      })
      api.addBuff({ key: 'ash:cd', stat: 'critDmg', value: 0.4 }, 'team')
      api.addBuff({ key: 'ash:fua', stat: 'critDmg_fua', value: 0.8 }, 'team')
      if (api.eidolon >= 1) api.addBuff({ key: 'ash:e1', stat: 'vuln', value: 0.24 }, 'team')
      if (api.eidolon >= 6) api.addDebuff({ key: 'ash:res', stat: 'resShred', value: 0.2, persist: true })
      shadow(api)
    },
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    onAnyActionStart(api) {
      if (api.eidolon >= 1 && !api.custom.wounded && hpFraction(api) <= 0.5) {
        api.custom.wounded = true
        api.addBuff({ key: 'ash:e1', stat: 'vuln', value: 0.36 }, 'team')
      }
    },
    onBattleReady(api) {
      if (!api.ctx.opts.techniques) return
      api.custom.charge += api.skillOf('technique').params[2]
      api.cast('technique', { code: 'T' })
    },
    onAction(api) {
      const c = api.custom
      const slot = api.skill.slot
      if (api.phase === 'before') {
        if (slot === 'skill') gluttony(api, 1)
        if (slot === 'ult') {
          if (api.eidolon >= 4) api.addBuff({ key: 'ash:e4', stat: 'atkPct', value: 0.4, duration: 3 })
          gluttony(api, 2)
        }
        return
      }
      if (slot === 'skill') api.gainSP(api.skill.params[4])
      if (slot !== 'fua') return
      if (api.skill.enhanced && c.spent) {
        gluttony(api, -api.skillOf('ult').params[2])
        if (api.eidolon >= 2) gluttony(api, Math.floor(c.spent * 0.35))
      }
      gluttony(api, api.skill.params[4])
      const lc = cone(api, '23056')
      if (lc && ++c.attacks % lc[1] === 0) shadow(api)
    },
    onAttackResolved(api) {
      const c = api.custom
      const p = api.skillOf('talent').params
      if (api.actor === api.index) {
        if (api.skill.slot === 'ult') {
          c.charge = Math.min(p[1], c.charge + api.skill.params[1])
          follow(api, true)
        }
      } else {
        api.gainEnergy(p[6])
        if (c.charge >= p[2] && !incapacitated(api.custom, api.unit)) {
          c.charge -= p[2]
          follow(api)
        }
      }
    },
  },
}

function resetFocus(api) {
  if (api.position || !api.custom.wounded) return
  api.custom.wounded = false
  api.addBuff({ key: 'ash:e1', stat: 'vuln', value: 0.24 }, 'team')
}
