// Novaflare (4.2). The generated base kit still contains pre-update traces.
// https://www.prydwen.gg/star-rail/characters/firefly
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { character, consumeHp, restore } from '../health.js'

const countdown = 'ff:countdown'
const enhanced = (slot) => slot === 'enhancedSkill' || slot === 'enhancedBasic'

function repeat(api) {
  if (api.eidolon >= 2 && api.custom.extraAt !== api.unit.turns) {
    api.custom.extraAt = api.unit.turns
    api.extraTurn()
  }
}

function updateOverload(api) {
  // Recompute when attacking. In-combat ATK can change after entering Combustion.
  // Hit-only ATK and other characters' stat conversions cannot be converted again.
  // https://www.reddit.com/r/FireflyMains/comments/1ihinhi/
  // https://github.com/fribbels/hsr-optimizer/blob/main/src/lib/conditionals/character/1300/Robin.ts
  // Devour Skill03_Attack uses AttackConvert with independent stacks.
  const converted =
    (api.getBuff('rb:atk')?.value || 0) +
    api.unit.buffs.reduce((sum, b) => (b.key?.startsWith('devour:reward:') ? sum + b.value : sum), 0)
  const eligible = api.stats().atk - converted
  const steps = Math.max(0, Math.floor((eligible - 1800) / 10 + 1e-9))
  if (steps === api.custom.overloadSteps) return
  api.custom.overloadSteps = steps
  if (steps)
    api.addBuff({ key: 'ff:atkbe', stat: 'breakEffect', value: steps * 0.008, label: 'Перегрузка ядра' })
  else api.removeBuff('ff:atkbe')
}

function enterCombustion(api) {
  const [vulnerability, efficiency, speed, timerSpeed] = api.skill.params
  const e6 = api.eidolon >= 6
  api.custom.burn = true
  api.custom.delays = 0
  api.addTimer({ id: countdown, spd: timerSpeed })
  api.addBuff({ key: 'ff:spd', stat: 'spd', value: speed, label: 'Полное сгорание · скорость' })
  api.addBuff({ key: 'ff:be', stat: 'breakEffect', value: 0.25, label: 'Полное сгорание · эффект пробития' })
  api.addBuff({
    key: 'ff:res',
    stat: 'effectRes',
    value: api.skillOf('talent').params[3] + (api.eidolon >= 4 ? 0.5 : 0),
  })
  api.addBuff({
    key: 'ff:wbe',
    stat: 'weaknessBreakEfficiency',
    value: efficiency + (e6 ? 0.5 : 0),
    label: 'Полное сгорание · эффективность',
  })
  api.addBuff({
    key: 'ff:vb',
    stat: 'vuln_break',
    value: vulnerability,
    label: 'Полное сгорание · уязвимость',
  })
  if (e6) api.addBuff({ key: 'ff:e6', stat: 'resPen_Fire', value: 0.2, label: 'Светлячок E6' })
}

function opening(api) {
  if (api.index === api.ctx.openingActor) api.cast('technique', { code: 'T', noSP: true })
}

export const override = {
  name: 'Firefly',
  patchKit(kit, member) {
    // Keep Skill's fixed energy and action advance. Ultimate grants its other
    // effects via a separate speed-70 timer, not a number of Firefly turns.
    const ult = skillBySlot(kit, 'ult')
    ult.effects = ult.effects.filter((e) => e.stat === 'actionAdvance')
    skillBySlot(kit, 'talent').effects = []
    skillBySlot(kit, 'technique').toughness = { aoe: 60 }
    const skill = skillBySlot(kit, 'enhancedSkill')
    for (const hit of skill.hits) if (hit.extra?.stat === 'breakEffect') hit.extra.capParam = 6
    skill.spCost = member.eidolon >= 1 ? 0 : 1
    clearTraces(kit)
    clearEidolons(kit, [1, 4, 6])
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.setEnergy(Math.max(api.unit.energy, api.member.energyMax * 0.5))
      updateOverload(api)
    },
    onWaveReady: opening,
    onBattleReady: opening,
    onTimer(api) {
      if (api.timer.id !== countdown) return
      api.removeTimer(countdown)
      api.custom.burn = false
      for (const key of ['ff:spd', 'ff:be', 'ff:res', 'ff:wbe', 'ff:vb', 'ff:sb', 'ff:e6'])
        api.removeBuff(key)
    },
    ultReady(api) {
      return api.energyReady && !api.custom.burn
    },
    actions(api) {
      if (!api.custom.burn) return
      const basic = { code: 'A+', slot: 'enhancedBasic' }
      if (api.mode === 'basicOnly' || api.sp() < api.skillOf('enhancedSkill').spCost) return [basic]
      const skill = { code: 'E+', slot: 'enhancedSkill' }
      return api.mode === 'skillFirst' ? [skill] : [skill, basic]
    },
    onAnyActionStart(api) {
      if (api.actor !== api.index) return
      const slot = api.skill.slot
      if (slot === 'enhancedSkill' || slot === 'technique') {
        // Implanting a weakness does not remove the enemy's existing Fire RES.
        api.addDebuff({
          key: 'ff:weak',
          scope: slot === 'technique' ? 'aoe' : 'blast',
          stat: 'weak_Fire',
          value: 1,
          duration: api.skill.params[slot === 'technique' ? 1 : 3],
          label: 'Огненная уязвимость',
        })
      }
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'after') {
        if (slot === 'ult') enterCombustion(api)
        if (slot === 'enhancedSkill' && api.eidolon >= 1) api.removeBuff('ff:e1')
        return
      }
      if (slot === 'skill') consumeHp(api, api.index, api.skill.params[1])
      if (enhanced(slot)) {
        const sam = character(api)
        restore(api, sam, sam.max * api.skill.params[slot === 'enhancedBasic' ? 1 : 2])
      }
      updateOverload(api)
      if (!api.custom.burn || !enhanced(slot)) return
      if (slot === 'enhancedSkill' && api.eidolon >= 1) {
        api.addBuff({ key: 'ff:e1', stat: 'defIgnore', value: 0.15, label: 'Светлячок E1' })
      }
      const be = api.stats().breakEffect + 1e-9
      if (be >= 1.5)
        api.addBuff({
          key: 'ff:sb',
          stat: 'superBreak',
          value: be >= 3 ? 1.5 : 1,
          label: 'Сверхпробитие СЭМа',
        })
      else api.removeBuff('ff:sb')
    },
    onDefeat(api) {
      if (api.custom.burn && api.actor === api.index && api.caster === api.index && enhanced(api.slot))
        repeat(api)
    },
    onBreak(api) {
      if (!api.custom.burn || api.breaker !== api.index || !['A+', 'E+'].includes(api.entry?.action)) return
      if (api.custom.delays < 3) {
        api.advanceTimer(countdown, -0.1)
        api.custom.delays++
      }
      repeat(api)
    },
  },
}
