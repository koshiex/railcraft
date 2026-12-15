// https://www.prydwen.gg/star-rail/characters/silver-wolf/
// Novaflare. Seeded rolls use individual Bug types.
import { dropEffects, skillBySlot } from './_util.js'
import { countDebuffs } from '../equipment.js'
import { debuff, uniform } from '../random.js'
import { attackPositions } from '../targets.js'
import { recordDebuff } from './1308_acheron.js'
import params from './novaflare.json' with { type: 'json' }

function bug(api, kind, base, positions) {
  const p = api.skillOf('talent').params
  for (const i of positions) {
    if (!debuff(api, kind, base, false, api.entry, i)) continue
    recordDebuff(api, i)
    const step = api.state.rng ? Math.floor(uniform(api.state, 'wolf:bugType') * 3) : api.custom.bugs[i]++ % 3
    const stat = ['atkReduction', 'defShred', 'slow'][step]
    api.addDebuff({ key: 'wolf:bug:' + stat, stat, value: p[step], duration: p[4] + 1 }, i)
  }
}
// https://www.taptap.cn/moment/690994511572108605
// If slot one is already covered, choose among the remaining absent
// types. Ignore our own previous implant because it can be refreshed.
function implantType(api) {
  const types = [...new Set(api.ctx.members.map((m) => m.element))]
  const available = types.filter(
    (el) =>
      !api.ctx.enemyWeak[el] &&
      !api.enemy().debuffs.some((b) => b.stat === 'weak_' + el && b.key !== 'wolf:weak'),
  )
  if (!api.state.rng || available.length < 2 || available[0] === types[0]) return available[0]
  return available[Math.floor(uniform(api.state, 'wolf:implantType') * available.length)]
}
function implant(api) {
  const p = api.skill.params
  const el = implantType(api)
  if (el && debuff(api, 'Серебряный Волк · добавление уязвимости', p[1])) {
    recordDebuff(api, 0)
    api.removeBuff('wolf:weak', 'enemy', 0)
    api.removeBuff('wolf:type', 'enemy', 0)
    api.addDebuff({ key: 'wolf:weak', scope: 'single', stat: 'weak_' + el, value: 1, duration: p[2] })
    api.addDebuff({
      key: 'wolf:type',
      scope: 'single',
      stat: 'resShred_' + el,
      value: p[3],
      duration: p[2],
      group: 'wolf:weak',
    })
  }
  if (debuff(api, 'Серебряный Волк · снижение сопротивления', p[4])) {
    recordDebuff(api, 0)
    api.addDebuff({ key: 'wolf:res', stat: 'resShred', value: p[5], duration: p[6], scope: 'single' })
  }
}

// All targets share their elite class. Select the first eligible survivor.
// The Skill's independent All-Type RES reduction and Bugs are not implants.
function transferImplant(api) {
  const old = api.enemy(api.position).debuffs
  if (!old.some((d) => d.key === 'wolf:weak')) return
  for (let p = 0; p < api.ctx.enemyCount; p++) {
    if (api.defeated.includes(p) || api.enemy(p).debuffs.some((d) => d.key === 'wolf:weak')) continue
    for (const status of old) {
      if (status.key !== 'wolf:weak' && status.key !== 'wolf:type') continue
      const { key, stat, value, group, remaining } = status
      api.addDebuff({ key, stat, value, group, duration: remaining }, p)
    }
    return
  }
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    for (const s of kit.skills) {
      s.params = params['1' + s.id] ?? s.params
      s.hits = []
      s.specials = []
    }
    for (const slot of ['basic', 'skill']) skillBySlot(kit, slot).hits = [{ param: 0 }]
    const q = skillBySlot(kit, 'ult')
    q.hits = [{ param: 0, target: 'aoe' }]
    q.toughness = { aoe: 60 }
    const t = skillBySlot(kit, 'technique')
    t.hits = [{ param: 0, target: 'aoe', dmgType: 'technique' }]
    t.toughness = { aoe: 60 }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.bugs = Array(api.ctx.enemyCount).fill(0)
      api.gainEnergy(20, undefined, { regen: true })
      if (api.eidolon >= 2) api.addDebuff({ key: 'wolf:e2', stat: 'vuln', value: 0.2, persist: true })
    },
    onDefeat: transferImplant,
    onReinforcement(api) {
      api.custom.bugs[api.position] = 0
    },
    onBattleReady(api) {
      if (api.index === api.ctx.openingActor) api.cast('technique', { code: 'T', noSP: true })
    },
    onTurnStart(api) {
      api.gainEnergy(5, undefined, { regen: true })
    },
    onBreak(api) {
      bug(api, 'Серебряный Волк · Баг при пробитии', 1, [api.position])
    },
    onAnyAction(api) {
      if (!api.isAttack || api.eidolon < 2) return
      bug(api, 'Серебряный Волк · Баг E2', 1, attackPositions(api))
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (slot === 'technique') api.addBuff({ key: 'wolf:opening', stat: 'ignoreWeakness', value: 1 })
        if (slot === 'skill') implant(api)
        if (slot === 'ult')
          for (let i = 0; i < api.ctx.enemyCount; i++) {
            if (!debuff(api, 'Серебряный Волк · снижение защиты', p[1], false, api.entry, i)) continue
            recordDebuff(api, i)
            api.addDebuff({ key: 'wolf:def', stat: 'defShred', value: p[2], duration: p[3] }, i)
          }
        const layers = Math.min(5, Math.floor(api.stats().effectHitRate * 10 + 1e-7))
        if (layers) api.addBuff({ key: 'wolf:side', stat: 'atkPct', value: 0.1 * layers })
        if (api.eidolon >= 6)
          api.addBuff({ key: 'wolf:e6', stat: 'dmgBonus', value: 0.2 * Math.min(5, countDebuffs(api.state)) })
        return
      }
      bug(api, 'Серебряный Волк · Баг таланта', api.skillOf('talent').params[3], attackPositions(api))
      if (slot === 'ult' && api.eidolon >= 1) {
        const count = Math.min(5, countDebuffs(api.state))
        api.gainEnergy(7 * count, undefined, { regen: true })
        if (count && api.eidolon >= 4)
          api.deal(
            { mult: 0.2, count, target: 'aoe', dmgType: 'additional', additional: true },
            'Серебряный Волк',
            api.entry,
          )
      }
      for (const k of ['wolf:side', 'wolf:e6', 'wolf:opening']) api.removeBuff(k)
    },
  },
}
