// https://hsr.keqingmains.com/imbibitor-lunae/
// Basic hit splits: https://www.taptap.cn/moment/445889444000566320
// Ultimate split: Fribbels HSR Optimizer, ImbibitorLunae.ts (30 / 30 / 40).
import { clearEidolons, clearTraces, levelOf, skillById, skillBySlot } from './_util.js'
import { pickParams, relicBonuses } from '../effects.js'

import { affinity } from '../../../shared/affinitive.js'
const ex = affinity(1213)
const [threshold, ratio, gain, bonus, more, duration] = ex.params
function addSquama(api, n) {
  const max = api.skillOf('ult').params[3] + (api.member.member.affinitive ? more : 0)
  api.custom.squama = Math.min(max, api.custom.squama + n)
}
// Avatar_DanHengIL_00_ExRank01_InsertPhase02: pay no SP and trigger
// follow-up effects. Only the damage also counts as Basic ATK damage.
function extraAttack(api) {
  const hits = ex.split.map((f) => ({
    target: 'aoe',
    dmgType: 'basic',
    asFua: true,
    element: 'Imaginary',
    scaling: 'atk',
    mult: f * ratio,
  }))
  const parts = hits.map((hit, i) => ({ hits: [hit], aoe: ex.stance * ex.split[i] }))
  api.cast(
    {
      ...api.skillOf('talent'),
      id: 'il:ex1',
      name: 'Судьбоносный Эйдолон',
      slot: 'fua',
      energyGain: ex.energy,
      hits,
      toughness: { aoe: ex.stance, parts },
    },
    { code: 'F', noSP: true },
  )
}

const slots = ['basic', 'enhancedBasic', 'enhancedBasic2', 'enhancedBasic3']
const ids = ['121301', '121308', '121310', '121312']
const stages = [2, 3, 5, 7]
const primary = [0.5, 0.5, 1.6, 0.6, 0.6, 0.6, 0.6]

function configureAttacks(kit, member) {
  for (const [stage, id] of ids.entries()) {
    const skill = skillById(kit, id)
    const level = levelOf(kit, member, skill, 'basic')
    const main = skill.params[level - 1][0]
    const per = main / [1, 2.6, 3.8, 5][stage]
    // Keep the extra stages selectable while resolving all three at
    // Basic's effective trace level, including the E3 increase.
    skill.slot = slots[stage]
    if (stage > 1) {
      skill.maxLevel = skill.params.length
      skill.defaultLevel = level
    }
    skill.hits = []
    for (let i = 0; i < stages[stage]; i++) {
      skill.hits.push({ multiplier: per * primary[i], dmgType: 'basic' })
      if (i >= 3)
        skill.hits.push({ multiplier: per * (i < 5 ? 0.3 : 0.6), target: 'adjacent', dmgType: 'basic' })
    }
  }
  const ult = skillBySlot(kit, 'ult')
  const [main, side] = ult.params[levelOf(kit, member, ult) - 1]
  ult.hits = [0.3, 0.3, 0.4].flatMap((p) => [
    { multiplier: main * p },
    { multiplier: side * p, target: 'adjacent' },
  ])
  const tech = skillBySlot(kit, 'technique')
  tech.tag = 'MazeAttack'
  tech.hits[0].dmgType = 'technique'
}

function enhanced(api, stage) {
  const used = Math.min(stage, api.custom.squama)
  api.custom.squama -= used
  // Squama count as spent SP for allies like Sparkle. Credit them directly
  // against this attack's cost, without generating real SP or refund triggers.
  api.cast(
    { ...api.skillOf(slots[stage]), slot: 'enhancedBasic' },
    { code: 'A' + '+'.repeat(stage), spCost: stage, squamaUsed: used },
  )
}

function basicGear(api) {
  if (api.member.ch.heretic) api.addBuff({ key: 'il:heretic', stat: 'atkPct', value: 0.2, duration: 2 })
  const lc = api.member.member.lightcone
  if (lc?.id !== '23015') return
  const [, duration, maxStacks, atk, err] = pickParams(
    api.ctx.data.lightcones[lc.id].params,
    lc.superimposition,
  )
  const count = api.getBuff('il:err')?.stacks || 0
  api.addBuff({ key: 'il:atk', stat: 'atkPct', value: atk, maxStacks, duration })
  api.addBuff({ key: 'il:err', stat: 'energyRegen', value: err, maxStacks, duration })
  // castSkill snapshots ERR before activating Dragon's Call.
  if (count < maxStacks) api.gainEnergy(api.skill.energyGain * err)
}

export const override = {
  patchKit(kit, member) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) s.effects = []
    configureAttacks(kit, member)
    member.disabledEffects = [
      ...(member.disabledEffects || []),
      'lc:23015:1',
      'lc:23015:2',
      'relic:134:set4:1',
    ]
    kit.heretic = relicBonuses(member.relics).some((r) => r.id === '134' && r.pieces === 4)
    return kit
  },
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { squama: 0, pen: 0 })
      api.gainEnergy(15, api.index, { regen: true })
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    actions(api) {
      const options = []
      if (api.mode !== 'basicOnly') {
        for (let stage = 3; stage > 0; stage--) {
          if (api.requested?.includes('+') && stage !== api.requested.length - 1) continue
          const spCost = Math.max(0, stage - api.custom.squama)
          if (spCost > api.sp()) continue
          options.push({
            code: 'A' + '+'.repeat(stage),
            slot: slots[stage],
            spCost,
            run: (a) => enhanced(a, stage),
          })
          if (api.mode === 'skillFirst') return options
        }
      }
      options.push({ code: 'A', slot: 'basic' })
      return options
    },
    onAction(api) {
      const slot = api.skill.slot
      const stage = ids.indexOf(api.skill.id)
      const c = api.custom
      if (api.phase === 'before') {
        if (api.ctx.enemyWeak.Imaginary || api.enemy().debuffs.some((d) => d.stat === 'weak_Imaginary')) {
          api.addBuff({ key: 'il:a6', stat: 'critDmg', value: 0.24 })
        }
        if (stage >= 0) basicGear(api)
        if (stage === 3 && c.pen) {
          api.addBuff({ key: 'il:e6', stat: 'resPen_Imaginary', value: c.pen * 0.2 })
          c.pen = 0
        }
        if (slot === 'fua') {
          api.addBuff({ key: 'il:ex1', stat: 'dmgBonus', value: bonus, duration })
          c.attack = { stage: -2, hit: 0 }
        } else if (stage >= 0 || slot === 'ult') c.attack = { stage, hit: 0 }
        return
      }
      delete c.attack
      api.removeBuff('il:a6')
      api.removeBuff('il:e6')
      if (slot === 'technique') addSquama(api, api.skill.params[0])
      if (slot === 'fua') {
        addSquama(api, gain)
        if (!api.unit.inTurn) api.removeBuff('il:heart')
      }
      if (slot === 'ult') {
        addSquama(api, api.skill.params[2] + Number(api.eidolon >= 2))
        if (api.eidolon >= 2) api.advance(1)
        if (!api.unit.inTurn) api.removeBuff('il:heart')
      }
    },
    onHit(api) {
      const attack = api.custom.attack
      if (!attack || api.hit.additional) return
      // Resolve the primary and adjacent components together. They constitute
      // one hit, including when the enemy has no adjacent targets.
      const blast = attack.stage === -1 || (attack.stage >= 2 && attack.hit >= 3)
      if (blast && api.hit.target !== 'adjacent') return
      attack.hit++
      const [value, cap] = api.skillOf('talent').params
      const maxStacks = cap + (api.eidolon >= 1 ? 4 : 0)
      for (let i = 0; i < (api.eidolon >= 1 ? 2 : 1); i++)
        api.addBuff({ key: 'il:heart', stat: 'dmgBonus', value, maxStacks })
      if (attack.stage >= 2 && attack.hit >= 3 && attack.hit < stages[attack.stage]) {
        const [cd, limit] = api.skillOf('skill').params
        api.addBuff({
          key: 'il:outroar',
          stat: 'critDmg',
          value: cd,
          maxStacks: limit,
          duration: api.eidolon >= 4 ? 1 : null,
        })
      }
    },
    onAnyAction(api) {
      if (api.actor !== api.index && api.skill.slot === 'ult' && api.eidolon >= 6) {
        api.custom.pen = Math.min(3, api.custom.pen + 1)
      }
    },
    onSPChange(api) {
      if (api.amount < 0 && api.member.member.affinitive)
        api.custom.exSpent = (api.custom.exSpent || 0) - api.amount
    },
    onActionResolved(api) {
      const c = api.custom
      if (!c.exSpent || c.firing || api.state._depth > 0) return
      c.firing = true
      while (c.exSpent >= threshold) {
        c.exSpent -= threshold
        extraAttack(api)
      }
      delete c.firing
    },
    onAttackResolved(api) {
      if (api.actor === api.index && api.member.policy.ultMode === 'asap' && ids.includes(api.skill.id))
        api.castUlt()
    },
    onAnyTurnEnd(api) {
      if (api.actor !== api.index) return
      api.removeBuff('il:heart')
      if (api.eidolon < 4) api.removeBuff('il:outroar')
    },
  },
}
