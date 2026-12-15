// Novaflare 4.2, 1121702/4. https://www.prydwen.gg/star-rail/characters/huohuo/
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { recipient, spiritOf } from '../recipients.js'
import { cleanse } from '../enemy-effects.js'
import { party, restore, lowest } from '../health.js'
import params from './novaflare.json' with { type: 'json' }

function provision(api, duration) {
  api.custom.turns = duration
  api.custom.cleanses = 6
  if (api.eidolon >= 1) {
    api.addBuff({ key: 'huohuo:spd', label: 'Хохо E1', stat: 'spdPct', value: 0.12 }, 'team')
    api.addBuff({ key: 'huohuo:heal', stat: 'outgoingHeal', value: 0.2 })
  }
}
function heal(api, t, base) {
  restore(api, t, base, false, api.eidolon >= 4 ? 0.8 * (1 - (t.pool.hpRatio ?? 1)) : 0)
  if (api.eidolon >= 6 && !t.kind) {
    api.addBuff({ key: 'huohuo:e6', label: 'Хохо E6', stat: 'dmgBonus', value: 0.5, duration: 2 }, t.i)
  }
}
function trigger(api) {
  if (api.custom.turns <= 0) return
  const p = api.skillOf('talent').params
  const amount = p[2] * api.stats().hp + p[4]
  const allies = party(api)
  const actor = allies.find((t) => t.i === api.actor && !!t.kind === !!api.spirit)
  // 1121704, OnPhase1 and OnBeforeSkillUse each repeat PointB3, dispel
  // and heal per target. Re-evaluate HP before each new targeting pass.
  // https://news.17173.com/content/04222026/121306060.shtml
  function provide(target) {
    api.gainEnergy(1, api.index, { regen: true })
    if (target.kind !== 'netherwing' && api.custom.cleanses) {
      const unit = target.kind ? recipient(api, spiritOf(target.i)) : api.forUnit(target.i)
      if (cleanse(unit, true)) api.custom.cleanses--
    }
    heal(api, target, amount)
  }
  provide(actor)
  provide(lowest(allies))
  const injured = allies.filter((t) => (t.pool.hpRatio ?? 1) <= p[5])
  injured.sort((a, b) => a.max * a.pool.hpRatio - b.max * b.pool.hpRatio)
  for (const t of injured) provide(t)
}
export const override = {
  patchKit(kit) {
    clearTraces(kit)
    clearEidolons(kit)
    skillBySlot(kit, 'skill').params = params[1121702]
    skillBySlot(kit, 'talent').params = params[1121704]
    skillBySlot(kit, 'ult').effects = []
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.gainEnergy(30, api.index, { regen: true })
      provision(api, 2)
    },
    onTurnStart(api) {
      if (api.custom.turns > 0 && --api.custom.turns === 0) {
        api.removeBuff('huohuo:spd', 'team')
        api.removeBuff('huohuo:heal')
      }
    },
    onAnyTurnStart: trigger,
    onSpriteTurnStart: trigger,
    onAnyActionStart(api) {
      if (api.skill.slot === 'ult') trigger(api)
    },
    onAction(api) {
      if (api.phase !== 'after' || !['skill', 'ult'].includes(api.skill.slot)) return
      provision(api, api.skillOf('talent').params[0] + (api.eidolon >= 1 ? 1 : 0))
      if (api.skill.slot === 'skill') {
        // Skill02_Phase02 heals the primary target before its neighbours.
        // A selectable memosprite occupies a slot even without enemy attacks.
        const line = party(api).filter(
          (t) => !t.pool.abducted && t.pool.hpRatio !== 0 && t.kind !== 'netherwing',
        )
        const i = line.findIndex((t) => !t.kind && t.i === api.member.allyTarget)
        if (i < 0) return
        cleanse(api.forUnit(line[i].i), true)
        const p = api.skill.params
        const hp = api.stats().hp
        heal(api, line[i], hp * p[0] + p[1])
        for (const t of [line[i - 1], line[i + 1]]) if (t) heal(api, t, hp * p[2] + p[3])
        return
      }
      const [pct, atk, duration] = api.skill.params
      for (const ally of api.ctx.members) {
        if (ally.idx === api.index) continue
        if (ally.ultResource === 'energy') api.gainEnergy(pct * ally.energyMax, ally.idx)
        const value = atk + (ally.energyMax >= 160 && ally.ultResource === 'energy' ? 0.24 : 0)
        api.addBuff({ key: 'huohuo:atk', label: 'Хохо · атака', stat: 'atkPct', value, duration }, ally.idx)
      }
    },
  },
}
