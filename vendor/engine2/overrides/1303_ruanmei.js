// https://hsr.keqingmains.com/ruan-mei/
// https://www.prydwen.gg/star-rail/characters/ruan-mei
import { clearEidolons, skillBySlot } from './_util.js'
import { hitPositions } from '../targets.js'
import { recordDebuff } from './1308_acheron.js'

function updateOvertone(api) {
  const active = api.getBuff('rm:wbe')
  if (!active) return
  const steps = Math.max(0, Math.min(6, Math.floor((api.stats().breakEffect - 1.2) * 10 + 1e-9)))
  const value = api.skillOf('skill').params[0] + 0.06 * steps
  const current = api.getBuff('rm:db')
  if (current?.value === value && current.remaining === active.remaining) return
  api.addBuff(
    {
      key: 'rm:db',
      stat: 'dmgBonus',
      value,
      duration: active.remaining,
      tickOnCaster: true,
      label: 'Обертон · урон',
    },
    'team',
  )
}

export const override = {
  name: 'Ruan Mei',
  patchKit(kit) {
    skillBySlot(kit, 'skill').effects = []
    const ult = skillBySlot(kit, 'ult')
    ult.effects = []
    // Keep the hit data for enemyTurn, but arm it only on attacks during the zone.
    // The unmodified parser registers a permanent trigger on every Ultimate cast.
    const rebloom = ult.hits.find((hit) => hit.trigger === 'onBreakRecover')
    rebloom.trigger = 'onMarkedRecovery'
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'technique').hits = []
    for (const trace of kit.traces) trace.effects = trace.effects.filter((e) => e.stat !== 'energyFlat')
    clearEidolons(kit, [1, 2, 4])
    return kit
  },
  hooks: {
    onBattleStart(api) {
      // This ATK is conditional on the recipient of each hit. It must
      // never feed back into an ally's live panel or stat conversion.
      if (api.eidolon >= 2) api.shared.reedside = 0.4
    },
    onBattleEntry(api) {
      if (api.ctx.opts.techniques) api.cast('skill', { code: 'T', noSP: true })
    },
    onTurnStart(api) {
      api.gainEnergy(5, api.index, { regen: true })
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'skill') {
        const [, efficiency, duration] = api.skill.params
        api.addBuff(
          {
            key: 'rm:wbe',
            stat: 'weaknessBreakEfficiency',
            value: efficiency,
            duration,
            tickOnCaster: true,
            label: 'Обертон · эффективность пробития',
          },
          'team',
        )
        updateOvertone(api)
      }
      if (api.skill.slot === 'ult') {
        const [pierce, turns] = api.skill.params
        const zone = { duration: turns + (api.eidolon >= 6 ? 1 : 0), tickOnCaster: true }
        api.addBuff(
          { ...zone, key: 'rm:res', stat: 'resPen', value: pierce, label: 'Поле Жуань Мэй' },
          'team',
        )
        if (api.eidolon >= 1)
          api.addBuff({ ...zone, key: 'rm:e1', stat: 'defIgnore', value: 0.2, label: 'Жуань Мэй E1' }, 'team')
      }
    },
    onAnyActionStart(api) {
      if (!api.isAttack) return
      updateOvertone(api)
    },
    onAnyAction(api) {
      if (!api.isAttack) return
      if (!api.getBuff('rm:res')) return
      for (const pos of hitPositions(api.entry, api.actorMember.charId)) {
        const target = api.enemy(pos)
        if (target.rmSpent || target.rmMarked) continue
        target.rmMarked = true
        recordDebuff(api, pos)
      }
    },
    onReinforcement(api) {
      const target = api.enemy(api.position)
      delete target.rmMarked
      delete target.rmSpent
    },
    onBreak(api) {
      if (api.eidolon >= 4)
        api.addBuff({ key: 'rm:e4', stat: 'breakEffect', value: 1, duration: 3, label: 'Жуань Мэй E4' })
      const mult = api.skillOf('talent').params[1] + (api.eidolon >= 6 ? 2 : 0)
      api.deal(
        {
          scaling: 'break',
          mult,
          position: api.position,
          target: 'single',
          dmgType: 'break',
          element: 'Ice',
        },
        'Талант Жуань Мэй',
      )
    },
    onTargetTurn(api) {
      for (const pos of api.positions) {
        const enemy = api.enemy(pos)
        if (!enemy.broken) continue
        // A mark persists after the zone ends but cannot trigger again
        // before this particular target recovers.
        enemy.triggers = (enemy.triggers || []).filter((t) => t.key !== 'rm:rebloom')
        if (enemy.rmMarked) {
          const ult = api.skillOf('ult')
          enemy.triggers.push({
            key: 'rm:rebloom',
            owner: api.index,
            slot: 'ult',
            name: ult.name,
            hitIdx: ult.hits.findIndex((hit) => hit.trigger === 'onMarkedRecovery'),
            remaining: 1,
          })
          enemy.rmMarked = false
          enemy.rmSpent = true
        } else {
          enemy.rmSpent = false
        }
      }
    },
  },
}
