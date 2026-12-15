// https://www.prydwen.gg/star-rail/characters/clara/
import { cleanse, incapacitated } from '../enemy-effects.js'
import { dropEffects, skillBySlot } from './_util.js'
import { counterSkill } from '../targets.js'
import { check, roll } from '../random.js'

export const override = {
  patchKit(kit) {
    dropEffects(kit, () => true)
    skillBySlot(kit, 'skill').hits.length = 1
    skillBySlot(kit, 'talent').hits = []
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.enhanced = 0
      api.custom.assists = 0
      api.custom.cleanseCredit = 0
      if (api.ctx.openingActor === api.index && api.ctx.usesAggro) {
        const [duration, value] = api.skillOf('technique').params
        api.addBuff({ key: 'clara:tech', stat: 'aggro', duration, value })
      }
      api.addBuff({ key: 'svarog:revenge', stat: 'dmgBonus_fua', value: 0.3 })
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'ult') {
        api.addBuff({
          key: 'clara:reduction',
          stat: 'dmgReduction',
          value: api.skill.params[3],
          duration: api.skill.params[2],
        })
        if (api.ctx.usesAggro)
          api.addBuff({
            key: 'clara:ult',
            stat: 'aggro',
            duration: api.skill.params[2],
            value: api.skill.params[0],
          })
        api.custom.enhanced = api.skill.params[4] + (api.eidolon >= 6 ? 1 : 0)
        if (api.eidolon >= 2) api.addBuff({ key: 'svarog:e2', stat: 'atkPct', value: 0.3, duration: 2 })
      }
      if (api.skill.slot === 'skill')
        for (let position = 0; position < api.ctx.enemyCount; position++) {
          const enemy = api.enemy(position)
          if (!enemy.markedByClara) continue
          api.deal({ mult: api.skill.params[1], dmgType: 'skill', position }, 'Метка контратаки', api.entry)
          if (api.eidolon < 1) delete enemy.markedByClara
        }
    },
    onDefeat(api) {
      delete api.enemy(api.position).markedByClara
    },
    onBeforeEnemyAttack(api) {
      // SkillTree01 and AddRevenge both fire before the hit, even while
      // Clara is controlled. A successful dispel can restore her counter.
      api.enemy(api.attacker).markedByClara = true
      if (api.state.rng) {
        if (!check(api, 'Клара · снятие ослабления', 0.35)) return
      } else {
        // Seven procs per twenty attacks in the deterministic rotation.
        api.custom.cleanseCredit += 7
        if (api.custom.cleanseCredit < 20) return
        api.custom.cleanseCredit -= 20
      }
      cleanse(api, true)
    },
    onEnemyAttack(api) {
      const direct = api.targets.includes(api.index)
      // Rank06_ListenBeHit adds the skill mark independently of the
      // chance to launch a counter against an ally's attacker.
      if (!direct && api.eidolon >= 6) api.enemy(api.attacker ?? 0).markedByClara = true
      if (direct && api.eidolon >= 4)
        api.addBuff({ key: 'clara:e4', stat: 'dmgReduction', value: 0.3, duration: 1, tickOnCaster: true })
      if (incapacitated(api.custom, api.unit)) return
      const enhanced = api.custom.enhanced > 0
      if (!direct && !enhanced) {
        // Fixed, reproducible order for E6's 50% assist proc.
        if (api.eidolon < 6 || (api.state.rng ? !roll(api.state, 'clara:e6', 0.5) : ++api.custom.assists % 2))
          return
      }
      const talent = api.skillOf('talent')
      const mult = talent.params[1] + (enhanced ? api.skillOf('ult').params[1] : 0)
      const main = { mult, scaling: 'atk', target: 'single', dmgType: 'fua', element: 'Physical' }
      const hits = [main]
      if (enhanced) {
        api.custom.enhanced--
        hits.push({ ...main, target: 'adjacent', mult: mult * 0.5 })
      }
      const toughness = enhanced ? talent.toughness : { main: talent.toughness.main }
      api.cast(counterSkill(api, { ...talent, slot: 'fua', hits, toughness }), { code: 'F' })
    },
  },
}
