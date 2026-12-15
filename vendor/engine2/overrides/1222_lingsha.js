// https://hsr.keqingmains.com/q/lingsha-quickguide/
// https://honkai-star-rail.fandom.com/wiki/Mistdance_Manifest
import { incapacitated } from '../enemy-effects.js'
import { dropEffects, skillBySlot } from './_util.js'
import { cone, party, restore } from './_memory.js'

function refresh(api) {
  const be = Math.min(2, api.stats().breakEffect)
  if (api.custom.lastBE === be) return
  api.custom.lastBE = be
  api.addBuff({ key: 'lingsha:atk', stat: 'atkPct', value: be * 0.25 })
  api.addBuff({ key: 'lingsha:heal', stat: 'outgoingHeal', value: be * 0.1 })
}

function befog(api) {
  const p = api.skillOf('ult').params
  api.addDebuff({ key: 'lingsha:befog', stat: 'vuln_break', value: p[3], duration: p[4], scope: 'aoe' })
}

function summon(api) {
  const c = api.custom
  const [spd, , , , cap, , amount] = api.skillOf('talent').params
  if (!c.charges) {
    api.addTimer({ id: 'fuyuan', spd })
    if (api.eidolon >= 6) api.addDebuff({ key: 'lingsha:e6', stat: 'resShred', value: 0.2 })
  }
  c.charges = Math.min(cap, c.charges + amount)
}

function heal(api, ratio, flat, single = false) {
  refresh(api)
  const atk = api.stats().atk
  const targets = party(api)
  if (single) {
    const lowest = targets.reduce((a, b) => ((a.pool.hpRatio ?? 1) <= (b.pool.hpRatio ?? 1) ? a : b))
    restore(api, lowest, atk * 0.4)
  }
  for (const t of targets) restore(api, t, atk * ratio + flat)
}

function followUp(api) {
  const skill = api.skillOf('talent')
  const p = skill.params
  const hit = { scaling: 'atk', dmgType: 'fua', element: 'Fire', target: 'aoe', mult: p[1], count: 1 }
  const bounce = { ...hit, target: 'random', mult: p[7] }
  const parts = [
    { aoe: 30, hits: [hit] },
    { random: 30, hits: [bounce], prefer: 'Fire' },
  ]
  if (api.eidolon >= 6) {
    for (let i = 0; i < 4; i++) parts.push({ random: 15, hits: [{ ...bounce, mult: 0.5 }], prefer: 'Fire' })
  }
  // One bounce after the AoE, prioritizing a non-broken Fire weakness.
  // Trials evaluate this priority again before each subsequent bounce.
  const hits = parts.flatMap((part) => part.hits)
  api.cast({ ...skill, slot: 'fua', hits, toughness: { parts } }, { code: 'F' })
}

function observeLoss(api) {
  const c = api.custom
  if (!c.charges || api.unit.turns < c.readyAt || c.emergency) return
  const low = api.ctx.members.some((m) => (api.state.custom[m.charId].hpRatio ?? 1) <= 0.6 + 1e-9)
  if (low) c.emergency = true
}

function respond(api) {
  if (incapacitated(api.custom, api.unit)) return
  const c = api.custom
  if (!c.emergency) return
  c.emergency = false
  c.readyAt = api.unit.turns + 2
  if (c.charges) followUp(api)
}

function shred(api) {
  if (api.eidolon < 1) return
  for (let p = 0; p < api.ctx.enemyCount; p++) {
    const en = api.enemy(p)
    const active = en.broken || api.ctx.enemyCfg.alwaysBroken
    const applied = en.debuffs.some((b) => b.key === 'lingsha:e1')
    if (active && !applied)
      api.addDebuff({ key: 'lingsha:e1', stat: 'defShred', value: 0.2, untilRecovery: true }, p)
    if (!active && applied) api.removeBuff('lingsha:e1', 'enemy', p)
  }
}

export const override = {
  name: 'Lingsha',
  patchKit(kit) {
    dropEffects(kit, () => true)
    // The follow-up belongs to a timed summon, never to each normal action.
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'basic').energyGain += 10
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charges = 0
      api.custom.readyAt = 0
      if (api.eidolon >= 1) api.addBuff({ key: 'lingsha:wbe', stat: 'weaknessBreakEfficiency', value: 0.5 })
      if (api.ctx.opts.techniques) {
        summon(api)
        befog(api)
      }
      refresh(api)
      shred(api)
    },
    onBattleReady: refresh,
    onTimer(api) {
      if (incapacitated(api.custom, api.unit)) return
      if (api.timer.id !== 'fuyuan') return
      followUp(api)
      if (--api.custom.charges === 0) {
        api.removeTimer('fuyuan')
        api.removeBuff('lingsha:e6', 'enemy')
      }
    },
    onHpLoss: observeLoss,
    onSpriteHpLoss: observeLoss,
    onEnemyAttack: respond,
    onActionResolved: respond,
    onAnyActionStart: shred,
    onBreak: shred,
    onAnyTurnStart(api) {
      refresh(api)
      shred(api)
      respond(api)
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult') {
          befog(api)
          if (api.eidolon >= 2) {
            api.addBuff({ key: 'lingsha:e2', stat: 'breakEffect', value: 0.4, duration: 3 }, 'team')
          }
        }
        refresh(api)
        return
      }
      if (slot === 'skill') {
        summon(api)
        api.advanceTimer('fuyuan', p[3])
        heal(api, p[1], p[2])
      }
      if (slot === 'ult') {
        heal(api, p[1], p[2])
        api.advanceTimer('fuyuan', p[5])
        const lc = cone(api, '23032')
        if (lc) {
          const value = lc[1] + (api.stats().breakEffect + 1e-9 >= lc[2] ? lc[3] : 0)
          api.addDebuff({ key: 'lingsha:cone', stat: 'vuln', value, duration: lc[4] })
        }
      }
      if (slot === 'fua') heal(api, p[2], p[3], api.eidolon >= 4)
    },
  },
}
