// https://www.prydwen.gg/star-rail/characters/tingyun
// The attack conversion is capped at cast time. Both extra hits are dealt
// by the recipient and are Lightning even when the recipient is not.
import { clearEidolons, skillBySlot } from './_util.js'

const key = 'tingyun:benediction'

export const override = {
  patchKit(kit, member) {
    const skill = skillBySlot(kit, 'skill')
    skill.effects = []
    skill.hits = []
    skillBySlot(kit, 'talent').hits = []
    kit.traces.find((t) => t.anchor === 'Point08').effects = []
    const ult = skillBySlot(kit, 'ult')
    if (member.eidolon >= 6)
      ult.params.forEach((p) => {
        p[0] += 10
      })
    clearEidolons(kit)
    return kit
  },
  hooks: {
    onTurnStart(api) {
      api.gainEnergy(5, api.index, { regen: true })
    },
    onDefeat(api) {
      if (api.actor == null || api.eidolon < 2 || !api.getBuff(key, api.actor)) return
      const turn = api.state.units[api.actor].turns
      if (turn === api.custom.blessedTurn) return
      api.custom.blessedTurn = turn
      api.gainEnergy(5, api.actor, { regen: true })
    },
    onAction(api) {
      if (api.phase !== 'after' || api.skill.slot !== 'skill') return
      const target = api.member.allyTarget
      const [, ratio, duration, limit] = api.skill.params
      const value = Math.min(api.ctx.members[target].panel._base.atk * ratio, api.stats().atk * limit)
      api.addBuff({ key, label: 'Благословение', stat: 'atk', value, duration }, target)
    },
    onAnyAction(api) {
      const target = api.member.allyTarget
      if (!api.getBuff(key, target)) return
      if (api.actor === target && api.eidolon >= 1 && api.skill.slot === 'ult') {
        api.addBuff(
          { key: 'tingyun:speed', label: 'Попутный ветер', stat: 'spdPct', value: 0.2, duration: 1 },
          target,
        )
      }
      if (!api.isAttack || api.skill.slot === 'memo') return
      const hit = (mult) =>
        api.dealAs(
          target,
          {
            scaling: 'atk',
            mult,
            element: 'Thunder',
            dmgType: 'additional',
          },
          'Благословение Тинъюнь',
          api.entry,
        )
      if (api.actor === target) hit(api.skillOf('skill').params[0] + (api.eidolon >= 4 ? 0.2 : 0))
      if (api.actor === api.index) hit(api.skillOf('talent').params[0])
    },
  },
}
