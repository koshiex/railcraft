// https://hsr.keqingmains.com/q/moze-quickguide/
// https://www.prydwen.gg/star-rail/characters/moze
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'

function mark(api) {
  api.custom.charges = api.skill.params[1]
  api.custom.departed = true
  api.addDebuff({ key: 'moze:prey', stat: 'prey', value: 1, label: 'Жертва' })
  api.addDebuff({ key: 'moze:exposed', stat: 'vuln_fua', value: 0.25, label: 'Уязвимость к бонус-атакам' })
  if (api.eidolon >= 2) api.addDebuff({ key: 'moze:e2', stat: 'critDmg', value: 0.4 })
}

function rejoin(api) {
  api.custom.departed = false
  for (const key of ['moze:prey', 'moze:exposed', 'moze:e2']) api.removeBuff(key, 'enemy')
  // Losing Prey ends Moze's own absence, not Khaslana's Territory.
  if (api.shared.territory != null) {
    api.unit.returnDistance = 0.8
    return
  }
  api.unit.nextAv = api.av() + 10000 / api.stats().spd
  api.advance(0.2)
}

function follow(api) {
  const talent = api.skillOf('talent')
  const hit = { ...talent.hits[1], trigger: undefined }
  api.cast({ ...talent, slot: 'fua', hits: [hit] }, { code: 'F' })
}

export const override = {
  patchKit(kit, member) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) s.effects = []
    const talent = skillBySlot(kit, 'talent')
    for (const h of talent.hits) h.trigger = 'prey'
    if (member.eidolon >= 6) for (const p of talent.params) p[2] += 0.25
    Object.assign(skillBySlot(kit, 'ult').hits[0], { dmgType: 'ult', asFua: true })
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charges = 0
      api.custom.pending = 0
      api.custom.refund = true
      api.advance(0.3)
      if (api.eidolon >= 1) api.gainEnergy(20, api.index, { regen: true })
      if (api.ctx.opts.techniques && api.ctx.openingActor < 0 && api.findMember('1220') < 0) {
        api.addBuff({ key: 'moze:tech', stat: 'dmgBonus', value: 0.3, duration: 2, label: 'Скрытность' })
      }
    },
    onDefeat(api) {
      if (api.position !== 0 || !api.custom.departed) return
      api.custom.pending = api.custom.charges = 0
      rejoin(api)
    },
    onWaveStart(api) {
      if (api.unit.returnDistance != null) api.unit.returnDistance = 0.7
      else api.advance(0.3)
    },
    actions(api) {
      if (api.teamSize === 1) return [{ code: 'A', slot: 'basic' }]
      return api.defaults
    },
    onTurnStart(api) {
      api.custom.refund = true
    },
    onAnyTurnEnd(api) {
      if (api.actor === api.index && api.custom.departed) api.unit.nextAv = Number.MAX_SAFE_INTEGER
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'before') {
        if (slot === 'skill') mark(api)
        if (slot === 'ult' && api.eidolon >= 4)
          api.addBuff({ key: 'moze:e4', stat: 'dmgBonus', value: 0.3, duration: 2 })
      } else if (slot === 'fua' && api.custom.refund) {
        api.custom.refund = false
        api.gainSP(1)
      }
    },
    onAnyAction(api) {
      const c = api.custom
      if (!api.isAttack || !c.departed) return
      const own = api.actor === api.index
      const talent = api.skillOf('talent')
      // The marking Skill and Moze's own talent attacks also deal the
      // rider, but spend no Charge. His Ultimate does spend one.
      if (c.charges > 0 || own) {
        api.deal(
          { mult: talent.params[0], dmgType: 'additional' },
          'Жертва · дополнительный урон',
          own ? api.entry : undefined,
        )
        if (api.eidolon >= 1) api.gainEnergy(2, api.index, { regen: true })
      }
      if (c.charges > 0 && (!own || api.skill.slot === 'ult')) {
        c.charges--
        if (c.charges % talent.params[1] === 0) c.pending++
      }
    },
    onAttackResolved(api) {
      if (api.actor === api.index && api.skill.slot === 'fua') return
      const c = api.custom
      if (api.actor === api.index && api.skill.slot === 'ult') follow(api)
      while (c.pending > 0) {
        c.pending--
        follow(api)
      }
      if (c.departed && c.charges === 0) rejoin(api)
    },
  },
}
