// https://hsr.keqingmains.com/yanqing/
// Scale damage, energy and bar reduction by the fixed proc chance. Team
// observers see a single weighted follow-up event.
import { dropEffects, skillBySlot } from './_util.js'
import { hpFraction } from './_erudition.js'
import { scoredCrit, check, debuff } from '../random.js'
import { frozenAt } from '../equipment.js'
import { recordDebuff } from './1308_acheron.js'
function sync(api) {
  const [rate, cd] = api.skillOf('talent').params
  api.addBuff({ key: 'yan:rate', stat: 'critRate', value: rate, duration: 1 })
  api.addBuff({ key: 'yan:cd', stat: 'critDmg', value: cd, duration: 1 })
  api.addBuff({ key: 'yan:res', stat: 'effectRes', value: 0.2, duration: 1 })
  if (api.eidolon >= 2) api.addBuff({ key: 'yan:err', stat: 'energyRegen', value: 0.1, duration: 1 })
}
export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'talent').hits = []
    return kit
  },
  hooks: {
    onDefeat(api) {
      if (api.eidolon < 6) return
      for (const buff of api.unit.buffs)
        if (['yan:rate', 'yan:cd', 'yan:res', 'yan:err', 'yan:q', 'yan:qcd'].includes(buff.key))
          buff.remaining++
    },
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    onAction(api) {
      const { slot, params: p } = api.skill
      if (api.phase === 'before') {
        if (slot === 'skill') sync(api)
        if (slot === 'ult') {
          api.addBuff({ key: 'yan:q', stat: 'critRate', value: p[0], duration: 1 })
          if (api.getBuff('yan:rate'))
            api.addBuff({ key: 'yan:qcd', stat: 'critDmg', value: p[1], duration: 1 })
        }
        if (api.eidolon >= 4 && (api.custom.hpRatio ?? 1) >= 0.8)
          api.addBuff({ key: 'yan:e4', stat: 'resPen_Ice', value: 0.12 })
        if (api.ctx.opts.techniques && api.unit.turns <= 2 && hpFraction(api) >= 0.5)
          api.addBuff({ key: 'yan:tech', stat: 'dmgBonus', value: 0.3 })
        return
      }
      let extra = api.ctx.enemyWeak.Ice || api.enemy().debuffs.some((b) => b.stat === 'weak_Ice') ? 0.3 : 0
      if (api.eidolon >= 1 && frozenAt(api.state)) extra += 0.6
      if (extra)
        api.deal(
          {
            mult: extra * (slot === 'fua' && !api.state.rng ? p[2] : 1),
            additional: true,
            dmgType: 'additional',
          },
          'Ледяной удар',
          api.entry,
        )
      if (!api.ctx.opts.ignoreConditions && scoredCrit(api))
        api.addBuff({ key: 'yan:a6', stat: 'spdPct', value: 0.1, duration: 2 })
      api.removeBuff('yan:e4')
      api.removeBuff('yan:tech')
      if (slot === 'fua' && !api.ctx.opts.ignoreConditions && debuff(api, 'yanqing:freeze', p[5], 'freeze')) {
        api.custom.freeze = true
        recordDebuff(api, 0)
      }
    },
    onAttackResolved(api) {
      if (api.actor !== api.index || api.skill.slot === 'fua' || !api.getBuff('yan:rate')) return
      const talent = api.skillOf('talent')
      const p = talent.params
      if (!check(api, 'yanqing:talent', p[2])) return
      const scale = api.state.rng ? 1 : p[2]
      const hits = [{ target: 'single', scaling: 'atk', dmgType: 'fua', mult: p[3] * scale }]
      api.cast(
        {
          ...talent,
          slot: 'fua',
          energyGain: talent.energyGain * scale,
          hits,
          toughness: { main: 30 * scale },
        },
        { code: 'F' },
      )
    },
    onEnemyAttack(api) {
      if (api.hpLoss > 0 && api.targets.includes(api.index))
        for (const key of ['rate', 'cd', 'res', 'err']) api.removeBuff('yan:' + key)
    },
    onEnemyTurn(api) {
      if (!api.custom.freeze) return
      api.custom.freeze = false
      api.shared.skipFrozenTurn = true
      const p = api.skillOf('talent').params
      api.deal(
        { mult: p[4] * (api.state.rng ? 1 : p[2]), additional: true, dmgType: 'additional' },
        'Заморозка',
      )
    },
  },
}

function resetFocus(api) {
  if (!api.position) api.custom.freeze = false
}
