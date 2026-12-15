// https://www.prydwen.gg/star-rail/characters/cerydra
// https://www.gamersky.com/handbook/202509/2006910_3.shtml
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone } from './_memory.js'

const peerage = ['cer:skill', 'cer:pen', 'cer:e1skill']
const merit = ['cer:atk', 'cer:e1', 'cer:e2', 'cer:e6', 'cer:ode', ...peerage]
const actions = ['skill', 'enhancedSkill', 'basic', 'enhancedBasic']

function charge(api, n) {
  const c = api.custom
  const p = api.skillOf('skill').params
  c.charge = Math.min(p[2], c.charge + n)
  if (c.merit == null) return
  if (c.charge < p[3]) {
    for (const key of peerage) api.removeBuff(key, c.merit)
    return
  }
  api.addBuff({ key: 'cer:skill', stat: 'critDmg_skill', value: p[0], label: 'Титул' }, c.merit)
  api.addBuff({ key: 'cer:pen', stat: 'resPen', value: p[4] }, c.merit)
  if (api.eidolon >= 1) api.addBuff({ key: 'cer:e1skill', stat: 'defIgnore_skill', value: 0.2 }, c.merit)
}

function refresh(api) {
  const c = api.custom
  const p = api.skillOf('talent').params
  if (c.merit != null) {
    const self = api.getBuff('cer:atk')?.value || 0
    api.addBuff(
      { key: 'cer:atk', stat: 'atk', value: p[1] * (api.stats().atk - self), label: 'Военные заслуги' },
      c.merit,
    )
    if (c.ode) api.addBuff({ key: 'cer:ode', stat: 'critDmg', value: c.ode[0] }, c.merit)
  }
  const n = Math.min(20, Math.floor((api.stats().atk - 2000) / 100))
  if (n > 0) api.addBuff({ key: 'cer:cd', stat: 'critDmg', value: 0.18 * n })
  else api.removeBuff('cer:cd')
}

function designate(api, target) {
  const c = api.custom
  if (c.merit != null && c.merit !== target) {
    for (const key of merit) api.removeBuff(key, c.merit)
    c.charge = 0
  }
  c.merit = target
  refresh(api)
  if (api.eidolon >= 1) api.addBuff({ key: 'cer:e1', stat: 'defIgnore', value: 0.16 }, target)
  if (api.eidolon >= 2) {
    api.addBuff({ key: 'cer:e2', stat: 'dmgBonus', value: 0.4 }, target)
    api.addBuff({ key: 'cer:owner2', stat: 'dmgBonus', value: 1.6 })
  }
  if (api.eidolon >= 6) {
    api.addBuff({ key: 'cer:e6', stat: 'resPen', value: 0.2 }, target)
    api.addBuff({ key: 'cer:owner6', stat: 'resPen', value: 0.2 })
  }
}

function award(api) {
  const target = api.member.allyTarget
  designate(api, target)
  charge(api, api.skill.params[1])
  const spd = { key: 'cer:spd', stat: 'spd', value: 20, duration: 3 }
  api.addBuff(spd)
  api.addBuff(spd, target)
  if (api.eidolon >= 1) api.gainEnergy(2, target, { regen: true })
  const lc = cone(api, '23048')
  if (lc) api.addBuff({ key: 'cer:cone', stat: 'dmgBonus_skill', value: lc[3], duration: lc[4] }, target)
}

function offensive(s) {
  return !s.noCoup && (s.slot === 'skill' || s.slot === 'enhancedSkill')
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) {
      s.effects = []
      s.specials = []
    }
    skillBySlot(kit, 'talent').hits = []
    if (member.eidolon >= 4) for (const p of skillBySlot(kit, 'ult').params) p[0] += 2.4
    return kit
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { merit: null, charge: 0, remaining: api.skillOf('talent').params[3] })
      api.addBuff({ key: 'cer:cr', stat: 'critRate', value: 1 })
      refresh(api)
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) api.cast('skill', { code: 'T', noSP: true })
    },
    onOde(api, p) {
      api.custom.ode = p
      refresh(api)
    },
    onAnyActionStart(api) {
      const c = api.custom
      if (api.actor === api.index || api.actor === c.merit) refresh(api)
      if (api.actor !== c.merit || c.coup || !api.isAttack || !offensive(api.skill)) return
      if (c.charge < api.skillOf('skill').params[3]) return
      // The normal Skill pays the SP and spends any actor resource. Both
      // attacks keep Peerage. Neither may start a further Coup de Main.
      c.coup = true
      api.forUnit(c.merit).cast({ ...api.skill, coup: true }, { code: 'E×2', noSP: true })
    },
    onAction(api) {
      const c = api.custom
      if (api.phase === 'after') {
        const lc = cone(api, '23048')
        if (lc && api.skill.slot === 'ult') api.gainSP(lc[1])
        return
      }
      if (api.skill.slot === 'skill') award(api)
      if (api.skill.slot === 'ult') {
        if (c.merit == null) designate(api, 0)
        c.remaining = api.skillOf('talent').params[3]
        charge(api, api.skill.params[1])
      }
    },
    onAnyAction(api) {
      const c = api.custom
      if (api.actor !== c.merit) return
      if (api.isAttack && c.remaining > 0) {
        c.remaining--
        const mult = api.skillOf('talent').params[2] + (api.eidolon >= 6 ? 3 : 0)
        api.deal({ mult, dmgType: 'additional' }, 'Военные заслуги')
      }
      if (actions.includes(api.skill.slot)) {
        api.gainEnergy(5, api.index, { regen: true })
        if (!c.coup) charge(api, api.skillOf('talent').params[0])
      }
      if (!c.coup && api.skill.slot === 'ult' && !c.firstUlt && c.charge < api.skillOf('skill').params[2]) {
        c.firstUlt = true
        charge(api, 1)
      }
      if (c.coup && !api.skill.coup && offensive(api.skill)) {
        c.coup = false
        charge(api, -api.skillOf('skill').params[3] + (c.ode?.[1] ?? 0))
      }
    },
  },
}
