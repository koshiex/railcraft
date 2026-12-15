// https://www.prydwen.gg/star-rail/characters/trailblazer-destruction/
// https://hsr.gachabase.net/characters/8002/stelle-destruction/release
import { dropEffects, skillBySlot } from './_util.js'
import { character, restore } from '../health.js'

function resolve(api) {
  const [value, maxStacks] = api.skillOf('talent').params
  api.addBuff({ key: 'physical:resolve', stat: 'atkPct', value, maxStacks })
}
export const override = {
  patchKit(kit, member, ctx) {
    dropEffects(kit, () => true)
    const q = skillBySlot(kit, 'ult')
    const blast = ctx.enemyCount > 1
    q.hits = blast ? q.hits.slice(1) : q.hits.slice(0, 1)
    q.toughness = blast ? { main: 60, adjacent: 60 } : { main: 90 }
    skillBySlot(kit, 'skill').hits[0].targetBonus = 0.25
    if (blast) q.hits[0].targetBonus = 0.25
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.gainEnergy(15, api.index, { regen: true })
    },
    onBreak(api) {
      if (api.breaker !== api.index) return
      const [, maxStacks] = api.skillOf('talent').params
      resolve(api)
      api.addBuff({ key: 'physical:guard', stat: 'defPct', value: 0.1, maxStacks })
    },
    onDefeat(api) {
      if (api.actor !== api.index) return
      if (api.eidolon >= 6) resolve(api)
      if (api.eidolon < 1 || api.caster !== api.index || api.slot !== 'ult') return
      const first = api.defeated.find((p) => {
        const d = api.enemy(p).defeat
        return d.actor === api.index && d.caster === api.index && d.slot === 'ult'
      })
      if (api.position === first) api.gainEnergy(10, api.index, { regen: true })
    },
    onAction(api) {
      if (api.phase === 'before') {
        if (api.eidolon >= 4 && (api.enemy().broken || api.ctx.enemyCfg.alwaysBroken))
          api.addBuff({ key: 'physical:e4', stat: 'critRate', value: 0.25 })
      } else {
        api.removeBuff('physical:e4')
        if (
          api.eidolon >= 2 &&
          (api.ctx.enemyWeak.Physical || api.enemy().debuffs.some((b) => b.stat === 'weak_Physical'))
        )
          restore(api, character(api), 0.05 * api.stats().atk)
      }
    },
  },
}
