// Novaflare. https://www.prydwen.gg/star-rail/characters/welt/
// Sampled bounces use the prior Slow status of each target.
import { dropEffects, skillBySlot } from './_util.js'
import { debuff, uniform } from '../random.js'
import { aimedSkill, drawTarget } from '../bounces.js'
import { attackPositions, hitPositions } from '../targets.js'
import { recordDebuff } from './1308_acheron.js'
import params from './novaflare.json' with { type: 'json' }

const pendingDelay = Symbol('Weightless on attack start')

function imprison(api, chance, delay, slow) {
  for (let i = 0; i < api.ctx.enemyCount; i++) {
    if (!debuff(api, 'Вельт · Заключение', chance, 'imprisonment', api.entry, i)) continue
    if (api.skill) recordDebuff(api, i)
    api.addDebuff({ key: 'welt:prison', stat: 'slow', value: slow, duration: 1 }, i)
    api.advance(delay, 'enemy', i)
  }
}
function weightless(api, position = 0) {
  return api.enemy(position).debuffs.find((b) => b.key === 'welt:weightless')
}

function bounce(api, index, entry, hit) {
  const { custom: c, ctx } = api
  const skill = api.skillOf('skill')
  const p = skill.params
  const position = hit.position
  const slowed = api.enemy(position).spdCur < ctx.foes[position].spd
  if (slowed) c.procs[position]++
  if (api.eidolon >= 6) {
    if (slowed) {
      api.addBuff({ key: 'welt:e6-cr', stat: 'critRate', value: 0.3 })
      api.addBuff({ key: 'welt:e6-cd', stat: 'critDmg', value: 0.6 })
    } else {
      api.removeBuff('welt:e6-cr')
      api.removeBuff('welt:e6-cd')
    }
  }
  if (debuff(api, 'Вельт · замедление навыком', p[1], false, entry, position)) {
    recordDebuff(api, position, entry)
    api.addDebuff({ key: 'welt:slow', stat: 'slow', value: p[2], duration: p[3] }, position)
  }
  return { hits: [hit], position, ...(position === 0 ? { main: index === 0 ? 30 : 15 } : { other: 15 }) }
}

function afterDamage(api) {
  const { skill, custom: c } = api
  const { slot } = skill
  const talent = api.skillOf('talent').params
  const q = api.skillOf('ult').params
  const extra = (mult, count = 1, position = 0) =>
    api.deal({ mult, count, position, additional: true, dmgType: 'additional' }, 'Вельт', api.entry)
  // The first hit on an unslowed target enables subsequent talent procs.
  const procs = slot === 'skill' ? (api.state.rng ? c.procs : [4 + c.preSlowed[0]]) : c.preSlowed
  let count = 0
  for (const [position, n] of procs.entries()) {
    if (n) extra(talent[0], n, position)
    count += n
  }
  if (count && api.eidolon >= 2) api.gainEnergy(3 * count, undefined, { regen: true })
  if (slot === 'basic') extra(0.8 * skill.params[0])
  if (slot === 'skill') extra(1.2 * skill.params[0])
  if (slot === 'ult') {
    imprison(api, q[2], q[1], q[3])
    // Weightless explicitly bypasses both Effect RES and control RES.
    for (let i = 0; i < api.ctx.enemyCount; i++) recordDebuff(api, i)
    const add = (key, stat, value) =>
      api.addDebuff({ key, stat, value, duration: q[6], group: 'welt:weightless', scope: 'aoe' })
    add('welt:weightless', 'defShred', talent[1])
    add('welt:weightless-speed', 'slow', talent[2])
    if (api.eidolon >= 4) add('welt:weightless-res', 'resShred', 0.3)
    api.gainEnergy(5, undefined, { regen: true })
  }
  if (api.eidolon >= 1 && (slot === 'ult' || slot === 'skill')) {
    for (const p of hitPositions(api.entry, api.member.charId))
      if (weightless(api, p)) extra(q[0] * 0.4, 1, p)
  }
  for (const key of ['welt:conversion', 'welt:e6-cr', 'welt:e6-cd']) api.removeBuff(key)
}

export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    for (const s of kit.skills) {
      s.params = params['1' + s.id] ?? s.params
      s.hits = []
      s.specials = []
    }
    skillBySlot(kit, 'basic').hits = [{ param: 0 }]
    const skill = skillBySlot(kit, 'skill')
    skill.hits = [{ param: 0 }, { param: 0, count: 4, target: 'random' }]
    skill.energyGain = 30 // five hits, 6 each
    skill.toughness = { main: 30, random: 60 } // 10 + four 5-point bounces
    skillBySlot(kit, 'ult').hits = [{ param: 0, target: 'aoe' }]
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.gainEnergy(30, undefined, { regen: true })
    },
    resolveCast(api) {
      if (api.skill.slot !== 'skill') return
      if (!api.state.rng) return api.ctx.enemyCfg.defeatAll ? aimedSkill(api.skill) : undefined
      const hits = Array.from({ length: 5 }, (_, i) => ({
        ...api.skill.hits[Number(i > 0)],
        count: 1,
        position:
          i === 0
            ? 0
            : api.ctx.enemyCfg.defeatAll
              ? undefined
              : Math.floor(uniform(api.state, 'welt:bounce') * api.ctx.enemyCount),
      }))
      const parts = hits.map(
        (hit, i) => (owner, entry) =>
          bounce(
            owner,
            i,
            entry,
            hit.position == null
              ? { ...hit, position: drawTarget(owner.state, owner.ctx, owner.member.charId) }
              : hit,
          ),
      )
      return { ...api.skill, hits, toughness: { parts } }
    },
    onBattleReady(api) {
      if (!api.ctx.opts.techniques || ['1511', '1218', '1212'].some((id) => api.findMember(id) >= 0)) return
      const p = api.skillOf('technique').params
      imprison(api, p[0], p[1], p[2])
    },
    onAnyActionStart(api) {
      if (!api.isAttack) return
      const statuses = Array.from({ length: api.ctx.enemyCount }, (_, p) => weightless(api, p))
      if (!statuses.some(Boolean)) return
      api.entry[pendingDelay] = statuses
      if (!attackPositions(api).some((p) => statuses[p])) return
      api.addBuff(
        { key: 'welt:retribution', stat: 'dmgBonus', value: 0.1, duration: 2, maxStacks: 10 },
        api.actor,
      )
    },
    onAnyAction(api) {
      const statuses = api.entry[pendingDelay]
      if (!statuses) return
      delete api.entry[pendingDelay]
      const q = api.skillOf('ult').params
      for (const p of hitPositions(api.entry, api.actorMember.charId)) {
        const status = statuses[p]
        if (!status) continue
        const turn = api.enemy(p).turns
        if (status.turn !== turn) {
          status.turn = turn
          status.delays = 0
        }
        if (status.delays >= q[5]) continue
        api.advance(q[4], 'enemy', p)
        status.delays++
      }
    },
    onAction(api) {
      if (api.phase === 'after') return afterDamage(api)
      api.custom.preSlowed = Array.from(
        { length: api.skill.slot === 'ult' ? api.ctx.enemyCount : 1 },
        (_, p) => Number(api.enemy(p).spdCur < api.ctx.foes[p].spd),
      )
      const stacks = Math.max(0, Math.min(4, Math.floor(api.stats().effectHitRate * 10 + 1e-7) - 4))
      if (stacks) api.addBuff({ key: 'welt:conversion', stat: 'atkPct', value: 0.2 * stacks })
      if (api.skill.slot === 'skill') {
        if (api.state.rng) {
          api.custom.procs = Array(api.ctx.enemyCount).fill(0)
          return
        }
        const p = api.skill.params
        api.addDebuff({ key: 'welt:slow', stat: 'slow', value: p[2], duration: p[3] })
      }
      if (api.eidolon === 6 && api.skill.slot !== 'basic' && api.enemy().spdCur < api.ctx.enemySpd) {
        api.addBuff({ key: 'welt:e6-cr', stat: 'critRate', value: 0.3 })
        api.addBuff({ key: 'welt:e6-cd', stat: 'critDmg', value: 0.6 })
      }
    },
  },
}
