// https://www.prydwen.gg/star-rail/characters/boothill
// https://honkai-star-rail.fandom.com/wiki/Boothill
import { TOUGHNESS_UNIT } from '../formula.js'
import { dropEffects, skillBySlot } from './_util.js'
import { cone } from './_memory.js'

function refresh(api) {
  const p = cone(api, '23027')
  if (p) {
    const was = !!api.getBuff('boothill:cone')
    const active = api.stats().breakEffect + 1e-9 >= p[1]
    if (active && !was) api.addBuff({ key: 'boothill:cone', stat: 'spdPct', value: p[3] })
    if (!active && was) api.removeBuff('boothill:cone')
  }
  const be = Math.min(3, api.stats().breakEffect)
  if (api.custom.lastBE === be) return
  api.custom.lastBE = be
  api.addBuff({ key: 'boothill:rate', stat: 'critRate', value: be * 0.1 })
  api.addBuff({ key: 'boothill:cd', stat: 'critDmg', value: be * 0.5 })
}

function implant(api, duration) {
  api.addDebuff({ key: 'boothill:weak', stat: 'weak_Physical', value: 1, duration })
}

function duel(api) {
  const duration = api.skill.params[2]
  api.addDebuff({
    key: 'boothill:duel',
    stat: 'taunt',
    scope: 'single',
    value: 1,
    duration,
    tickOnCaster: true,
  })
  if (api.custom.technique) {
    implant(api, api.skillOf('technique').params[0])
    api.custom.technique = false
  }
}

function trickshot(api) {
  const c = api.custom
  c.pocket = Math.min(api.skillOf('talent').params[4], c.pocket + 1)
  api.gainEnergy(10, api.index, { regen: true })
  if (api.eidolon >= 2 && c.refundTurn !== api.state.steps) {
    c.refundTurn = api.state.steps
    api.gainSP(1)
    api.addBuff({ key: 'boothill:e2', stat: 'breakEffect', value: 0.3, duration: 2 })
  }
}

function fire(api) {
  const skill = api.skillOf('enhancedBasic')
  const [, , , reduction] = api.skillOf('talent').params
  const main = skill.toughness.main * (1 + reduction * api.custom.pocket)
  api.cast({ ...skill, toughness: { ...skill.toughness, main } }, { code: 'A+' })
}

function startAndFire(api) {
  api.cast('skill')
  fire(api)
}

function talent(api) {
  // The attack uses the Pocket Trickshot count at launch. Stacks earned by
  // breaking during this attack apply to the next one.
  const stacks = api.custom.atLaunch
  if (!stacks || !(api.enemy().broken || api.ctx.enemyCfg.alwaysBroken)) return
  const p = api.skillOf('talent').params
  const max = api.ctx.enemyToughness / TOUGHNESS_UNIT
  const cap = (p[5] * api.skillOf('basic').toughness.main) / TOUGHNESS_UNIT
  const mult = (p[stacks - 1] * (0.5 + Math.min(max, cap) / 40)) / (0.5 + max / 40)
  const hit = { scaling: 'break', dmgType: 'break', target: 'single', mult }
  for (const fraction of [0.2, 0.2, 0.6]) {
    api.deal({ ...hit, mult: mult * fraction }, 'Талант Бутхилла', api.entry)
  }
  if (api.eidolon >= 6) {
    api.deal({ ...hit, mult: mult * 0.4 }, 'Бутхилл E6', api.entry)
    api.deal({ ...hit, target: 'adjacent', mult: mult * 0.7 }, 'Бутхилл E6', api.entry)
  }
}

export const override = {
  name: 'Boothill',
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'basic').toughness.parts = [0.3, 0.7]
    skillBySlot(kit, 'ult').toughness.parts = [0.2, 0.8]
    skillBySlot(kit, 'enhancedBasic').toughness.parts = Array(6).fill(1 / 6)
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.pocket = api.eidolon >= 1 ? 1 : 0
      api.custom.technique = !!api.ctx.opts.techniques
      if (api.eidolon >= 1) api.addBuff({ key: 'boothill:e1', stat: 'defIgnore', value: 0.16 })
      refresh(api)
    },
    onBattleReady: refresh,
    onAnyTurnStart: refresh,
    onAnyTurnEnd: refresh,
    actions(api) {
      if (api.getBuff('boothill:duel', 'enemy')) return [{ code: 'A+', run: fire }]
      return api.defaults.map((a) => (a.slot === 'skill' ? { code: 'E', run: startAndFire } : a))
    },
    onAnyActionStart(api) {
      if (api.actor !== api.index || !api.isAttack) return
      refresh(api)
      if (api.getBuff('boothill:duel', 'enemy')) {
        // Standoff affects only attacks from Boothill, not damage from allies.
        const value = api.skillOf('skill').params[0] + (api.eidolon >= 4 ? 0.12 : 0)
        api.addBuff({ key: 'boothill:vuln', stat: 'vuln', value })
      }
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult') implant(api, params[2])
        if (slot === 'enhancedBasic') api.custom.atLaunch = api.custom.pocket
        if (slot === 'skill') duel(api)
        return
      }
      if (slot === 'ult') api.advance(params[1], 'enemy')
      if (slot === 'enhancedBasic') talent(api)
      if (api.getBuff('boothill:vuln')) api.removeBuff('boothill:vuln')
    },
    onBreak(api) {
      if (api.position || !api.getBuff('boothill:duel', 'enemy')) return
      api.custom.won = true
      trickshot(api)
    },
    onDefeat(api) {
      // https://www.hoyolab.com/article/29189322 — both conditions can
      // trigger in the same attack, even when an ally finishes the duel.
      if (api.position || !api.getBuff('boothill:duel', 'enemy')) return
      trickshot(api)
      api.custom.won = false
      refresh(api)
    },
    onAnyAction(api) {
      // A multi-hit attack can break the main bar and Exo in one Standoff.
      if (api.custom.won && !api.enemy().defeat) {
        api.custom.won = false
        api.removeBuff('boothill:duel', 'enemy')
      }
      refresh(api)
    },
  },
}
