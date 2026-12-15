// Novaflare 4.0. hsr.nanoka.cc 4.6.51, enhanced[1], skills 1130602/3/4.
// https://www.prydwen.gg/star-rail/characters/sparkle
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'

const cipher = [
  0.036, 0.0384, 0.0408, 0.0432, 0.0456, 0.048, 0.051, 0.054, 0.057, 0.06, 0.0624, 0.0648, 0.0672, 0.0696,
  0.072,
]
const figment = [
  0.02, 0.022, 0.024, 0.026, 0.028, 0.03, 0.0325, 0.035, 0.0375, 0.04, 0.042, 0.044, 0.046, 0.048, 0.05,
]

function speed(api) {
  if (api.eidolon >= 1) {
    api.addBuff({ key: 'sparkle:speed', label: 'Искорка E1', stat: 'spdPct', value: 0.15, duration: 2 })
  }
}

function dream(api, target, value, duration) {
  api.addBuff(
    { key: 'sparkle:dream', label: 'Искорка · крит. урон', stat: 'critDmg', value, duration },
    target,
  )
  api.addBuff(
    { key: 'sparkle:pen', label: 'Искорка · пробитие сопротивления', stat: 'resPen', value: 0.1, duration },
    target,
  )
}

// Figment ticks on Sparkle, but the extra vulnerability from Cipher depends
// on each attacker's own turn count. Neither is a target-side debuff.
function syncStacks(api) {
  const stacks = api.getBuff('sparkle:figment')?.stacks ?? 0
  for (let j = 0; j < api.teamSize; j++) {
    if (!stacks) {
      api.removeBuff('sparkle:vuln', j)
      api.removeBuff('sparkle:def', j)
      continue
    }
    const base = api.skillOf('talent').params[1]
    const extra = api.getBuff('sparkle:cipher', j) ? api.skillOf('ult').params[2] : 0
    api.addBuff(
      { key: 'sparkle:vuln', label: 'Искорка · уязвимость', stat: 'vuln', value: stacks * (base + extra) },
      j,
    )
    if (api.eidolon >= 2) {
      api.addBuff({ key: 'sparkle:def', label: 'Искорка E2', stat: 'defShred', value: stacks * 0.1 }, j)
    }
  }
}

export const override = {
  patchKit(kit, member) {
    const skill = skillBySlot(kit, 'skill')
    skill.params.forEach((p) => {
      p[2] = 2
    })
    skill.effects = []
    const ult = skillBySlot(kit, 'ult')
    ult.params = cipher.map((value) => [2, member.eidolon >= 4 ? 7 : 6, value, 3, 10])
    ult.effects = []
    const talent = skillBySlot(kit, 'talent')
    talent.params = figment.map((value) => [2, value, member.eidolon >= 4 ? 3 : 2, 3])
    talent.effects = talent.effects.filter((e) => e.stat === 'spMax')
    clearTraces(kit)
    clearEidolons(kit)
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.saved = 0
      api.custom.spent = 0
      api.addBuff({ key: 'sparkle:atk', label: 'Ноктюрн', stat: 'atkPct', value: 0.45 }, 'team')
      speed(api)
      // The engine already handles the technique's +3 SP.
      if (api.ctx.opts.techniques) api.gainEnergy(20, api.index, { regen: true })
    },
    actions(api) {
      if (!api.custom.free || api.mode === 'basicOnly') return
      const free = { code: 'E', slot: 'skill', spCost: 0 }
      return api.mode === 'skillFirst' ? [free] : [free, { code: 'A', slot: 'basic' }]
    },
    onAnyActionStart(api) {
      if (api.spCost <= 0) return
      const [duration, , , cap] = api.skillOf('talent').params
      const count = (api.getBuff('sparkle:figment')?.stacks ?? 0) + api.spCost
      api.addBuff({
        key: 'sparkle:figment',
        label: 'Иллюзия',
        stat: 'figment',
        value: 1,
        maxStacks: cap,
        duration,
      })
      api.setStacks('sparkle:figment', count)
      syncStacks(api)
      if (api.getBuff('sparkle:dream', api.actor)) api.gainEnergy(1, api.index, { regen: true })
      api.custom.spent += api.spCost
      if (api.custom.spent >= 3) api.custom.free = true
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params } = api.skill
      const target = api.member.allyTarget
      if (slot === 'basic') api.gainEnergy(10, api.index, { regen: true })
      if (slot === 'skill') {
        api.custom.free = false
        const value = params[1] + (params[0] + (api.eidolon >= 6 ? 0.3 : 0)) * api.stats().critDmg
        dream(api, target, value, params[2])
        if (target !== api.index) api.advance(params[3], target)
        if (api.eidolon >= 6) {
          for (let j = 0; j < api.teamSize; j++) {
            if (j !== target && api.getBuff('sparkle:cipher', j)) dream(api, j, value, params[2])
          }
        }
        speed(api)
      }
      if (slot === 'ult') {
        const [, points, , duration, limit] = params
        const overflow = Math.max(0, api.sp() + points - api.ctx.battle.maxSP)
        api.custom.saved = Math.min(limit, api.custom.saved + overflow)
        api.gainSP(points)
        api.addBuff(
          {
            key: 'sparkle:cipher',
            label: 'Шифр',
            stat: 'atkPct',
            value: api.eidolon >= 1 ? 0.4 : 0,
            duration,
          },
          'team',
        )
        syncStacks(api)
        const active = api.getBuff('sparkle:dream', target)
        if (api.eidolon >= 6 && active) dream(api, 'team', active.value, active.remaining)
      }
    },
    onAnyTurnEnd(api) {
      const refill = Math.min(api.custom.saved, api.ctx.battle.maxSP - api.sp())
      api.gainSP(refill)
      api.custom.saved -= refill
      api.custom.spent = 0
      syncStacks(api)
    },
  },
}
