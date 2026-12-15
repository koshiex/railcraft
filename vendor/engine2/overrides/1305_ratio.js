// https://www.prydwen.gg/star-rail/characters/dr-ratio
import { countDebuffs } from '../equipment.js'
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone } from './_memory.js'
import { check, debuff } from '../random.js'
import { hitPositions } from '../targets.js'

function summation(api, count) {
  if (!count) return
  const c = api.custom
  c.stacks = Math.min((c.stacks || 0) + count, api.eidolon >= 1 ? 10 : 6)
  api.addBuff({ key: 'ratio:rate', stat: 'critRate', value: c.stacks * 0.025, label: 'Обобщение' })
  api.addBuff({ key: 'ratio:cd', stat: 'critDmg', value: c.stacks * 0.05 })
}

function follow(api, chance) {
  if (api.state.rng) {
    if (!check(api, 'ratio:talent', chance)) return
    chance = 1
  }
  const t = api.skillOf('talent')
  // Expected-value simulation. A failed check contributes no damage,
  // energy or Toughness damage. Other units see one follow-up event.
  const hits = [{ ...t.hits[0], trigger: undefined, finalMultiplier: chance }]
  if (api.eidolon >= 2) {
    const count = Math.min(4, countDebuffs(api.state))
    if (count)
      hits.push({
        mult: 0.2,
        target: 'single',
        scaling: 'atk',
        dmgType: 'additional',
        count,
        finalMultiplier: chance,
      })
  }
  const energyGain = (t.energyGain + (api.eidolon >= 4 ? 15 : 0)) * chance
  const toughness = { main: t.toughness.main * chance }
  api.cast({ ...t, slot: 'fua', hits, energyGain, toughness }, { code: 'F' })
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) s.effects = []
    member.disabledEffects = [...(member.disabledEffects || []), 'lc:23020:1']
    skillBySlot(kit, 'talent').hits[0].trigger = 'cogito'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.folly = 0
      if (api.eidolon >= 1) summation(api, 4)
      if (api.eidolon >= 6) api.addBuff({ key: 'ratio:e6', stat: 'dmgBonus_fua', value: 0.5 })
      if (
        api.ctx.opts.techniques &&
        !['1511', '1218', '1212', '1004'].some((id) => api.findMember(id) >= 0)
      ) {
        const p = api.skillOf('technique').params
        const affected = Array.from({ length: api.ctx.enemyCount }, () =>
          debuff(api, 'Рацио · замедление техникой', p[1]),
        )
        for (const [position, success] of affected.entries()) {
          if (success)
            api.addDebuff({ key: 'ratio:slow', stat: 'slow', value: p[2], duration: p[3] }, position)
        }
      }
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'after') {
        if (slot === 'ult') api.custom.folly = api.skill.params[1] + Number(api.eidolon >= 6)
        if (slot === 'skill' && debuff(api, 'ratio:res', 1))
          api.addDebuff({ key: 'ratio:res', stat: 'effectResDown', value: 0.1, duration: 2 })
        return
      }
      const n = countDebuffs(api.state)
      if (slot === 'skill') {
        // The follow-up check precedes the Skill's own Effect RES reduction.
        const p = api.skillOf('talent').params
        api.custom.chance = Math.min(1, p[1] + n * p[2])
        summation(api, n)
      }
      if (n >= 3) api.addBuff({ key: 'ratio:deduction', stat: 'dmgBonus', value: 0.1 * Math.min(5, n) })
      else api.removeBuff('ratio:deduction')
      const lc = cone(api, '23020')
      if (!lc) return
      if (n) api.addBuff({ key: 'ratio:crit', stat: 'critDmg', value: lc[1] * Math.min(lc[2], n) })
      else api.removeBuff('ratio:crit')
      if (slot === 'ult') {
        api.addBuff({ key: 'ratio:dmg', stat: 'dmgBonus', value: lc[3], duration: lc[5] })
        api.addBuff({ key: 'ratio:ignore', stat: 'defIgnore_fua', value: lc[4], duration: lc[5] })
      }
    },
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    onAttackResolved(api) {
      if (api.actor === api.index) {
        if (api.skill.slot === 'skill') follow(api, api.custom.chance)
      } else if (
        api.custom.folly > 0 &&
        hitPositions(api.entry, api.ctx.members[api.actor].charId).includes(0)
      ) {
        api.custom.folly--
        follow(api, 1)
      }
    },
  },
}

function resetFocus(api) {
  if (!api.position) api.custom.folly = 0
}
