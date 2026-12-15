// https://hsr.keqingmains.com/misha/
// https://honkai-star-rail.fandom.com/wiki/Toughness/Data
import { dropEffects, skillBySlot } from './_util.js'
import { debuff } from '../random.js'
import { aimedPart, drawTarget, livePart } from '../bounces.js'
import { inflictFreeze, clearFreeze, tickFreeze } from './_freeze.js'
import { frozenAt } from '../equipment.js'

function frozen(api, position) {
  return frozenAt(api.state, position)
}
function freezeHit(api, index, entry, position) {
  const p = api.skillOf('ult').params
  inflictFreeze(api, 'misha:freeze', p[2] + (index === 0 ? 0.8 : 0), position, p[3], entry)
  if (frozen(api, position)) api.addBuff({ key: 'misha:frozen', stat: 'critDmg', value: 0.3 })
  else api.removeBuff('misha:frozen')
  if (api.eidolon >= 2 && debuff(api, 'misha:e2', 0.24, false, entry, position))
    api.addDebuff({ key: 'misha:e2', stat: 'defShred', value: 0.16, duration: 3 }, position)
}
function add(api, n) {
  const p = api.skillOf('ult').params
  api.custom.count = Math.min(p[4], (api.custom.count ?? p[0]) + n)
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    const q = skillBySlot(kit, 'ult')
    q.hits.length = 1
    return kit
  },
  hooks: {
    onBattleStart(api) {
      add(api, api.ctx.opts.techniques ? 2 : 0)
    },
    resolveCast(api) {
      const skill = api.skill
      if (skill.slot !== 'ult') return
      const extra = api.eidolon >= 1 ? api.ctx.enemyCount : 0
      const count = Math.min(skill.params[4], api.custom.count + extra)
      const hits = Array.from({ length: count }, (_, i) => ({
        ...skill.hits[0],
        target: i ? 'random' : 'single',
        position: !i
          ? 0
          : api.state.rng && !api.ctx.enemyCfg.defeatAll
            ? drawTarget(api.state, api.ctx, api.member.charId)
            : undefined,
        mult: skill.params[1] + (api.eidolon >= 4 ? 0.06 : 0),
      }))
      const parts = hits.map((h, i) => (owner, entry) => {
        if (i && owner.ctx.enemyCfg.defeatAll) {
          const part = livePart(owner, [h], 15)
          if (owner.state.rng && !owner.ctx.opts.ignoreConditions) freezeHit(owner, i, entry, part.position)
          return part
        }
        if (owner.state.rng && !owner.ctx.opts.ignoreConditions) freezeHit(owner, i, entry, h.position)
        return h.position == null ? { random: 15, hits: [h] } : aimedPart(h, h.position, i ? 15 : 30)
      })
      return { ...skill, hits, toughness: { parts } }
    },
    onSPChange(api) {
      if (api.amount >= 0) return
      add(api, -api.amount)
      api.gainEnergy(-api.amount * api.skillOf('talent').params[0], api.index, { regen: true })
    },
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (slot === 'ult') {
          if (api.state.rng) api.addBuff({ key: 'misha:a4', stat: 'effectHitRate', value: 0.6 })
          else if (!api.ctx.opts.ignoreConditions) {
            inflictFreeze(api, 'misha:freeze', p[2] + 0.8, 0, p[3])
            if (api.eidolon >= 2)
              api.addDebuff({ key: 'misha:e2', stat: 'defShred', value: 0.16, duration: 3 })
          }
          if (api.eidolon >= 6) api.addBuff({ key: 'misha:e6', stat: 'dmgBonus', value: 0.3 })
        }
        if (frozen(api, 0)) api.addBuff({ key: 'misha:frozen', stat: 'critDmg', value: 0.3 })
        return
      }
      api.removeBuff('misha:frozen')
      if (slot === 'skill') {
        add(api, p[2])
        if (api.custom.refund) {
          api.gainSP(1)
          api.custom.refund = false
        }
      }
      if (slot === 'ult') {
        api.removeBuff('misha:a4')
        api.custom.count = p[0]
        if (api.eidolon >= 6) api.custom.refund = true
      }
    },
    onAnyTurnEnd(api) {
      if (api.actor === api.index) api.removeBuff('misha:e6')
    },
    onTargetTurn: tickFreeze,
    onReinforcement: clearFreeze,
  },
}
