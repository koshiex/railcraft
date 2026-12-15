// Novaflare 4.2. Level tables from hsr.nanoka.cc 4.6.51, enhanced[1],
// skills 1110202/3/4. See https://www.prydwen.gg/star-rail/characters/seele
// Ordinary dummies cross HP thresholds without triggering defeat events.
import { clearEidolons, skillBySlot } from './_util.js'
import { hpFraction } from './_erudition.js'

const skillDamage = [1.8, 1.98, 2.16, 2.34, 2.52, 2.7, 2.925, 3.15, 3.375, 3.6, 3.78, 3.96, 4.14, 4.32, 4.5]

function amplify(api) {
  const [bonus, duration] = api.skillOf('talent').params
  api.addBuff({ key: 'seele:amp', label: 'Усиление Зеле', stat: 'dmgBonus', value: bonus, duration })
  api.addBuff({ key: 'seele:pen', label: 'Рваная рана', stat: 'resPen_Quantum', value: 0.25, duration })
}

export const override = {
  patchKit(kit, member) {
    const skill = skillBySlot(kit, 'skill')
    const talent = skillBySlot(kit, 'talent')
    skill.params = skillDamage.map((mult) => [mult, 0.25, 3, 0.5])
    skill.effects = [
      {
        key: 'seele:spd',
        trigger: 'onCast',
        stat: 'spdPct',
        target: 'self',
        value: { param: 1 },
        duration: 3,
        maxStacks: member.eidolon >= 2 ? 2 : 1,
      },
    ]
    skillBySlot(kit, 'ult').params = skillDamage.map((mult) => [mult * 2])
    talent.params = talent.params.map(([bonus]) => [bonus, 3])
    talent.effects = []
    // Lacerate requires Amplification. The Basic's 20% advance remains in the raw data.
    kit.traces.find((t) => t.anchor === 'Point07').effects = []
    clearEidolons(kit)
    return kit
  },
  hooks: {
    onBattleReady(api) {
      if (!api.ctx.opts.techniques || (api.ctx.openingActor >= 0 && api.ctx.openingActor !== api.index))
        return
      amplify(api)
      const mult = api.skillOf('skill').params[0]
      api.cast(
        {
          ...api.skillOf('technique'),
          hits: [
            {
              scaling: 'atk',
              mult,
              target: 'single',
              element: 'Quantum',
              dmgType: 'technique',
              fixedCrit: { rate: 1 },
            },
          ],
        },
        { code: 'T' },
      )
    },
    onAction(api) {
      if (api.skill.slot === 'ult' && api.phase === 'before') amplify(api)
    },
    onDamage(api) {
      if (api.eidolon < 1 || api.custom.wounded || hpFraction(api) > 0.8) return
      api.custom.wounded = true
      // E1 applies against this target without increasing out-of-combat
      // CRIT or unlocking a relic's unconditional CRIT rate requirement.
      for (const slot of ['basic', 'skill', 'ult'])
        api.addBuff({
          key: 'seele:e1:' + slot,
          stat: 'critRate_' + slot,
          value: 0.15,
        })
      api.addBuff({ key: 'seele:e1:def', stat: 'defIgnore', value: 0.2 })
    },
    onTurnStart(api) {
      api.custom.freeSkillUsed = false
    },
    onDefeat(api) {
      const own = api.actor === api.index
      if (own) {
        api.addBuff({
          key: 'seele:nightshade',
          stat: 'dmgBonus',
          value: 0.5,
          maxStacks: 3,
          duration: 3,
          label: 'Ночная тень',
        })
        if (api.eidolon >= 4) api.gainEnergy(15, api.index, { regen: true })
      }
      if (!api.position && api.caster != null) api.custom.redirect = true
      const direct = own && api.caster === api.index && ['basic', 'skill', 'ult'].includes(api.slot)
      const marked = api.eidolon >= 6 && !api.position && api.getBuff('seele:flurry', 'enemy')
      if (!(direct || marked)) return
      // The automatic Skill is a separate attack. A Resurgence action
      // itself does not generate another Resurgence when it defeats a foe.
      if (api.shared.resurging && api.code !== 'E*') return
      amplify(api)
      ;(api.shared.resurgences ??= []).push(api.index)
    },
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    onAttackResolved(api) {
      const redirect = api.custom.redirect
      delete api.custom.redirect
      if (api.custom.freeSkillUsed || (!redirect && hpFraction(api) > api.skillOf('skill').params[3])) return
      api.custom.freeSkillUsed = true
      api.cast('skill', { code: 'E*', noSP: true, noEnergy: true })
    },
    onAnyAction(api) {
      if (api.eidolon < 6 || !api.isAttack) return
      if (api.actor === api.index && api.skill.slot === 'ult') {
        api.custom.ultimate = api.entry.hits
          .filter((h) => h.charId === api.member.charId && h.type === 'ult')
          .reduce((sum, h) => sum + h.dmg, 0)
        api.addDebuff({
          key: 'seele:flurry',
          label: 'Вихрь бабочек',
          stat: 'butterfly',
          value: 1,
          duration: 3,
        })
      } else if (api.getBuff('seele:flurry', 'enemy')) {
        api.deal({ scaling: 'true', mult: 0.3, ref: api.custom.ultimate }, 'Вихрь бабочек', api.entry)
      }
    },
  },
}

function resetFocus(api) {
  if (api.position) return
  api.custom.wounded = false
  for (const key of ['basic', 'skill', 'ult', 'def']) api.removeBuff('seele:e1:' + key)
}
