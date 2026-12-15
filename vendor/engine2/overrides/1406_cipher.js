// https://www.prydwen.gg/star-rail/characters/cipher
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { applyToTargets, liesDance } from '../cone-models/statuses.js'
import { attackPositions } from '../targets.js'

function bonus(api) {
  const spd = api.stats().spd
  return spd >= 170 ? 1 : spd >= 140 ? 0.5 : 0
}

function shoes(api) {
  const value = bonus(api) / 2
  if (value) api.addBuff({ key: 'cipher:spd', stat: 'critRate', value, label: 'Скороходы' })
  else api.removeBuff('cipher:spd')
}

function record(api) {
  if (api.type === 'true' || (api.custom.paying && api.actor === api.index)) return
  // The Patron receives the actual portion of this hit, including
  // independently rolled crits and DR from intact bars.
  // The two rates apply to HP actually lost on the corresponding enemies.
  // Capping the aggregate after weighting would overvalue a dead Patron.
  const total = api.effectiveDamage ?? api.damage
  const main = api.effectiveMain ?? total * api.mainShare
  const extra = api.actor === api.index && api.type === 'fua' && api.eidolon >= 6 ? 0.16 : 0
  const credited = api.skillOf('talent').params[1] * main + 0.08 * (total - main) + extra * total
  const triple = api.type === 'technique' && api.actor === api.index
  const amount = credited * (1 + bonus(api)) * (api.eidolon >= 1 ? 1.5 : 1) * (triple ? 3 : 1)
  api.custom.tally = (api.custom.tally || 0) + amount
}

function pay(api) {
  const tally = api.custom.tally
  const p = api.skill.params
  const count = Math.min(3, api.ctx.enemyCount)
  const hit = { scaling: 'true', ref: tally, dmgType: 'true' }
  if (tally > 0) {
    api.deal({ ...hit, mult: p[1] }, 'Запись · основная цель', api.entry)
    for (let j = 0; j < count; j++) {
      api.deal({ ...hit, mult: p[2] / count, position: j }, 'Запись · доля цели ' + (j + 1), api.entry)
    }
  }
  api.custom.tally = api.eidolon >= 6 ? tally * 0.2 : 0
  api.custom.paying = false
}

export const override = {
  patchKit(kit) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) {
      s.effects = []
      s.specials = []
    }
    skillBySlot(kit, 'talent').hits[0].trigger = 'patron'
    skillBySlot(kit, 'skill').hits = [{ param: 0 }, { param: 1, target: 'adjacent' }]
    skillBySlot(kit, 'ult').hits = [{ param: 0 }, { param: 3 }, { param: 3, target: 'adjacent' }]
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.tally ??= 0
      api.custom.ready = true
      // All candidates tie on Max HP. The focus wins the immediate reassignment.
      api.addDebuff({ key: 'cipher:patron', stat: 'patron', value: 1, label: 'Постоялец', persist: true })
      api.addDebuff({ key: 'cipher:vuln', stat: 'vuln', value: 0.4, label: 'Уязвимость', persist: true })
      api.addBuff({ key: 'cipher:crit', stat: 'critDmg_fua', value: 1 })
      if (api.eidolon >= 6) api.addBuff({ key: 'cipher:e6', stat: 'dmgBonus_fua', value: 3.5 })
      shoes(api)
    },
    onBattleReady(api) {
      shoes(api)
      if (api.ctx.opts.techniques) api.cast('technique', { code: 'T' })
    },
    onTurnStart(api) {
      api.custom.ready = true
    },
    onDamage: record,
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        shoes(api)
        if (slot === 'skill') {
          applyToTargets(api, Math.min(3, api.ctx.enemyCount), 'Цифер · ослабление', p[5], {
            key: 'cipher:weaken',
            stat: 'weaken',
            value: p[2],
            duration: p[3],
            label: 'Ослабление',
          })
          api.addBuff({ key: 'cipher:atk', stat: 'atkPct', value: p[4], duration: p[3] })
        }
        if (slot === 'fua' && api.eidolon >= 1)
          api.addBuff({ key: 'cipher:e1', stat: 'atkPct', value: 0.8, duration: 2 })
        if (slot === 'ult') api.custom.paying = true
        return
      }
      if (slot === 'ult') pay(api)
      if (api.eidolon >= 2)
        applyToTargets(api, attackPositions(api), 'Цифер · уязвимость E2', 1.2, {
          key: 'cipher:e2',
          stat: 'vuln',
          value: 0.3,
          duration: 2,
        })
      const lc = cone(api, '23043')
      if (lc && api.isAttack) liesDance(api, lc)
    },
    onAttackResolved(api) {
      if (api.eidolon >= 4) api.deal({ mult: 0.5, dmgType: 'additional' }, 'Постоялец')
      if (!api.custom.ready || api.actor === api.index) return
      api.custom.ready = false
      const t = api.skillOf('talent')
      api.cast({ ...t, slot: 'fua', hits: [{ ...t.hits[0], trigger: undefined }] }, { code: 'F' })
    },
  },
}
