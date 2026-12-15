// https://www.prydwen.gg/star-rail/characters/dan-heng-permansor-terrae
// https://www.hoyolab.com/article/42165963
import { strength, shieldTargets, shieldsAt } from '../barriers.js'
import { lowest, party, restore } from '../health.js'
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { highestHP } from './_erudition.js'

const dragon = 'dan:souldragon'
const barrier = 'dan:shield'

function shield(api, amount, duration, extra = 0) {
  const p = api.skillOf('skill').params
  const cap = p[3] * (p[0] * api.stats().atk + p[1])
  const targets = shieldTargets(api)
  const current = (i) => shieldsAt(api, i).find((b) => b.key === barrier)?.value ?? 0
  const first = targets.reduce((a, b) => (current(a) <= current(b) ? a : b))
  const grant = (i) => Math.min(cap, current(i) + strength(api, amount + (i === first ? extra : 0)))
  for (const i of targets) {
    if (i >= 4) continue
    const spriteValue = targets.includes(i + 4) ? grant(i + 4) : undefined
    api.addBuff(
      { key: barrier, stat: 'shield', value: grant(i), spriteValue, duration, label: 'Щит Дань Хэна' },
      i,
    )
  }
}

function bond(api) {
  const c = api.custom
  const target = api.member.allyTarget
  if (c.bondmate != null && c.bondmate !== target) {
    for (const key of ['dan:bond', 'dan:e4', 'dan:e6', 'dan:ode']) api.removeBuff(key, c.bondmate)
  }
  c.bondmate = target
  const value = 0.15 * (api.stats().atk - (api.getBuff('dan:bond')?.value || 0))
  api.addBuff({ key: 'dan:bond', stat: 'atk', value, label: 'Соратник' }, target)
  if (api.eidolon >= 4) api.addBuff({ key: 'dan:e4', stat: 'dmgReduction', value: 0.2 }, target)
  if (api.eidolon >= 6) {
    api.addBuff({ key: 'dan:e6', stat: 'defIgnore', value: 0.12 }, target)
    api.addBuff({ key: 'dan:vuln', stat: 'vuln', value: 0.2 }, 'team')
  }
  if (c.ode) api.addBuff({ key: 'dan:ode', stat: 'dmgBonus', value: c.ode[0] }, target)
  if (!api.getTimer(dragon))
    api.addTimer({ id: dragon, name: 'Дракон духа', spd: api.skillOf('talent').params[4] })
}

function signature(api) {
  const p = cone(api, '23051')
  if (!p) return
  const all = party(api)
  const atk = api.stats().atk
  for (const t of all) restore(api, t, p[4] * atk)
  restore(api, lowest(all.filter((t) => !t.kind)), p[5] * atk)
  for (const m of api.ctx.members) {
    const owns =
      m.idx === api.custom.bondmate ||
      api.state.custom[m.charId].sprite ||
      ['1112', '1204', '1222'].includes(m.charId)
    api.addBuff({ key: 'dan:cone', stat: 'dmgBonus', value: p[1] + (owns ? p[2] : 0), duration: p[3] }, m.idx)
  }
}

function additional(api, mult, target = 'aoe', position) {
  const j = api.custom.bondmate
  if (j == null) return
  api.dealAs(
    j,
    { mult, dmgType: 'additional', target, position },
    'Соратник · дополнительный урон',
    api.entry,
  )
}

function assist(api) {
  const c = api.custom
  const q = api.skillOf('ult').params
  const factor = api.eidolon >= 2 ? 2 : 1
  additional(api, q[7] * factor)
  const strongest = highestHP(api)
  if (strongest != null) additional(api, 0.4 * factor, 'single', strongest)
  if (c.odeUses > 0) {
    const value = api.getBuff(barrier, c.bondmate)?.value || 0
    additional(api, (c.ode[3] * value) / Math.max(1, api.stats(c.bondmate).atk), 'single')
    c.odeUses--
  }
}

function summon(api) {
  const c = api.custom
  const s = api.skillOf('talent')
  const p = s.params
  const enhanced = c.enhanced > 0 || c.odeNow
  const factor = (enhanced && api.eidolon >= 2 ? 2 : 1) * (c.odeNow ? c.ode[4] : 1)
  const atk = api.stats().atk
  shield(api, factor * (atk * p[0] + p[1]), p[2], factor * (atk * 0.05 + 100))
  if (!enhanced) {
    api.log({ action: 'custom', skillName: 'Дракон духа · щит', energy: api.unit.energy })
    return
  }
  if (c.odeNow) c.odeNow = false
  else c.enhanced--
  const hits = [{ mult: api.skillOf('ult').params[1], dmgType: 'fua', target: 'aoe', scaling: 'atk' }]
  api.cast({ ...s, slot: 'fua', hits, name: 'Дракон духа' }, { code: 'F' })
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    member.disabledEffects = [...(member.disabledEffects || []), 'lc:23051:1', 'lc:23051:2']
    for (const s of kit.skills) {
      s.effects = []
      s.specials = []
    }
    skillBySlot(kit, 'ult').hits = [{ param: 0, target: 'aoe' }]
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.enhanced = 0
      api.advance(0.4)
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) api.cast('skill', { code: 'T', noSP: true })
    },
    onOde(api, p) {
      api.custom.ode = p
      api.custom.odeNow = true
      api.advanceTimer(dragon, 1)
    },
    onDemiurge(api, p) {
      const c = api.custom
      c.ode = p
      c.odeUses = p[2]
      if (c.bondmate != null) api.addBuff({ key: 'dan:ode', stat: 'dmgBonus', value: p[0] }, c.bondmate)
    },
    onTimer(api) {
      if (api.timer.id === dragon) summon(api)
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      const c = api.custom
      if (api.phase === 'before') {
        if (slot === 'skill') {
          bond(api)
          shield(api, p[0] * api.stats().atk + p[1], p[2])
        }
        if (slot === 'ult') {
          signature(api)
          if (api.eidolon >= 1) {
            api.gainSP(1)
            if (c.bondmate != null)
              api.addBuff({ key: 'dan:e1', stat: 'resPen', value: 0.18, duration: 3 }, c.bondmate)
          }
        }
        return
      }
      if (slot === 'fua') assist(api)
      if (slot === 'ult') {
        shield(api, p[3] * api.stats().atk + p[4], p[5])
        c.enhanced = p[2] + (api.eidolon >= 2 ? 2 : 0)
        if (api.eidolon >= 2) api.advanceTimer(dragon, 1)
        if (api.eidolon >= 6) additional(api, 3.3)
      }
    },
    onAttackResolved(api) {
      if (
        api.actor !== api.custom.bondmate ||
        api.skill.slot === 'memo' ||
        (api.actor === api.index && api.skill.slot === 'fua')
      )
        return
      api.gainEnergy(6, api.index, { regen: true })
      api.advanceTimer(dragon, 0.15)
    },
  },
}
