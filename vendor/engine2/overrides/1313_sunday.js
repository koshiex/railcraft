// https://hsr.keqingmains.com/q/sunday-quickguide/
// https://www.prydwen.gg/star-rail/characters/sunday/
import { clearEidolons, clearTraces } from './_util.js'
import { pickParams, relicBonuses } from '../effects.js'
import { lightningLord } from './1204_jingyuan.js'

export function summonTimer(unit) {
  switch (unit.charId) {
    case '1204':
      return lightningLord
    case '1112':
      return 'topaz:numby'
    case '1402':
      return 'aglaea:garmentmaker'
    case '1413':
      return 'evernight:evey'
    case '1407':
      return 'cast:netherwing'
    case '8007':
    case '8008':
      return 'mem:' + unit.idx
  }
}

function talent(api, target) {
  const [value, turns] = api.skillOf('talent').params
  const e6 = api.eidolon >= 6
  api.addBuff(
    { key: 'sun:talent', stat: 'critRate', value, duration: turns + Number(e6), maxStacks: e6 ? 3 : 1 },
    target,
  )
  updateOverflow(api, target)
}

function updateOverflow(api, target) {
  if (api.eidolon < 6) return
  const excess = api.getBuff('sun:talent', target) ? api.stats(target).critRate - 1 : 0
  if (excess > 0) api.addBuff({ key: 'sun:overflow', stat: 'critDmg', value: 2 * excess }, target)
  else api.removeBuff('sun:overflow', target)
}

function skill(api, unit) {
  const [advance, base, duration, extra] = api.skill.params
  const target = unit.idx
  const timer = summonTimer(unit)
  const active = timer && api.getTimer(timer)
  const dragon = api.state.custom['1414']?.bondmate === target && api.getTimer('dan:souldragon')
  const summon =
    active || dragon || unit.charId === '1222' || api.state.custom[unit.charId]?.sprite || unit.memoSkill
  const value = base + (summon ? extra : 0)
  api.addBuff({ key: 'sun:skill', stat: 'dmgBonus', value, duration }, target)
  talent(api, target)
  if (api.getBuff('sun:beatified', target)) api.gainSP(1)
  if (api.eidolon >= 1) api.addBuff({ key: 'sun:e1', stat: 'defIgnore', value: 0.16, duration: 2 }, target)
  if (unit.ch.path === 'Shaman') return
  // The actor wins ties with timers. Their Skill can therefore grant
  // Lightning-Lord additional hits before he attacks at this same AV.
  api.advance(advance, target)
  if (active) api.advanceTimer(timer, advance)
  if (dragon) api.advanceTimer('dan:souldragon', advance)
}

function ultimate(api, unit) {
  const [pct, ratio, duration, flat] = api.skill.params
  const target = unit.idx
  if (api.eidolon >= 2 && !api.custom.refunded) {
    api.gainSP(2)
    api.custom.refunded = true
  }
  if (target === api.index) return
  if (unit.ultResource === 'energy' || unit.charId === '1408')
    api.gainEnergy(Math.max(40, unit.energyMax * pct), target)
  const value = flat + ratio * api.stats().critDmg
  api.addBuff({ key: 'sun:beatified', stat: 'critDmg', value, duration, tickOnCaster: true }, target)
  if (api.eidolon >= 2)
    api.addBuff({ key: 'sun:e2', stat: 'dmgBonus', value: 0.3, duration, tickOnCaster: true }, target)
  if (api.eidolon >= 6) talent(api, target)
}

function gear(api, target) {
  if (api.member.ch.sacerdos) {
    api.addBuff({ key: 'sun:sacerdos', stat: 'critDmg', value: 0.18, maxStacks: 2, duration: 2 }, target)
  }
  const cone = api.member.member.lightcone
  if (cone?.id !== '23034') return
  const [energy, value, maxStacks, duration, period] = pickParams(
    api.ctx.data.lightcones[cone.id].params,
    cone.superimposition,
  )
  api.gainEnergy(energy, api.index, { regen: true })
  api.addBuff({ key: 'sun:hymn', stat: 'dmgBonus', value, maxStacks, duration }, target)
  if (++api.custom.casts % period === 0) api.gainSP(1)
}

function summonAttack(api) {
  const { charId } = api.ctx.members[api.actor]
  const { slot } = api.skill
  return (
    (slot === 'fua' && ['1204', '1112', '1222'].includes(charId)) || (slot === 'skill' && charId === '1112')
  )
}

export const override = {
  patchKit(kit, member) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) s.effects = []
    kit.sacerdos = relicBonuses(member.relics).some((r) => r.id === '121' && r.pieces === 4)
    member.disabledEffects = [
      ...(member.disabledEffects || []),
      'relic:121:set4:0',
      'lc:23034:0',
      'lc:23034:1',
      'lc:23034:2',
    ]
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.casts = 0
      api.custom.technique = !!api.ctx.opts.techniques
      api.gainEnergy(25, api.index, { regen: true })
    },
    onTurnStart(api) {
      if (api.eidolon >= 4) api.gainEnergy(8, api.index, { regen: true })
    },
    onAction(api) {
      if (api.phase !== 'after' || !['skill', 'ult'].includes(api.skill.slot)) return
      const target = api.member.allyTarget
      const unit = api.ctx.members[target]
      if (api.skill.slot === 'skill') skill(api, unit)
      else ultimate(api, unit)
      if (api.custom.technique) {
        const [value, duration] = api.skillOf('technique').params
        api.addBuff({ key: 'sun:tech', stat: 'dmgBonus', value, duration }, target)
        api.custom.technique = false
      }
      gear(api, target)
    },
    onAnyActionStart(api) {
      if (api.actor !== api.member.allyTarget) return
      updateOverflow(api, api.actor)
      if (api.eidolon >= 1 && summonAttack(api) && api.getBuff('sun:e1', api.actor)) {
        // Summons ignore 40% total, including the 16% inherited from the ally.
        api.addBuff({ key: 'sun:summon', stat: 'defIgnore', value: 0.24 }, api.actor)
      }
    },
    onAnyAction(api) {
      if (api.actor !== api.member.allyTarget) return
      if (api.eidolon >= 1 && summonAttack(api)) api.removeBuff('sun:summon', api.actor)
      updateOverflow(api, api.actor)
    },
    onAnyTurnEnd(api) {
      if (api.actor === api.member.allyTarget) updateOverflow(api, api.actor)
    },
  },
}
