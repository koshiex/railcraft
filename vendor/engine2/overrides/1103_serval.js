// https://www.prydwen.gg/star-rail/characters/serval
// https://www.miyoushe.com/sr/article/42562425
import { afflicted, apply, lands, matching, prepare, technique } from './_dot.js'
import { uniform } from '../random.js'

function shock(api, position, opening = false) {
  const p = api.skillOf(opening ? 'technique' : 'skill').params
  // A2 adds 20 percentage points to the Skill before EHR and resistance.
  const chance = opening ? p[0] : api.skill.slot === 'ult' ? 1 : p[2] + 0.2
  if (!lands(api, 'Сервал · Шок', chance, position)) return
  apply(api, 'Thunder', position, opening ? p[1] : p[4], opening ? p[2] : p[3])
}

export const override = {
  patchKit: prepare,
  hooks: {
    onBattleStart(api) {
      api.gainEnergy(15, api.index, { regen: true })
    },
    onBattleReady: technique,
    onDefeat(api) {
      if (api.actor === api.index) api.addBuff({ key: 'serval:a6', stat: 'atkPct', value: 0.2, duration: 2 })
    },
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    bonusAgainst(api, _hit, position) {
      if (api.eidolon < 6) return 0
      // The panel shows the bonus on the focus. After a partial wipe
      // its neighbours may still be Shocked, or vice versa.
      const bonus = afflicted(api, 'Thunder', position) ? 0.3 : 0
      return bonus - (api.getBuff('serval:e6')?.value ?? 0)
    },
    onAction(api) {
      const { slot, params } = api.skill
      const count = api.ctx.enemyCount
      if (api.phase === 'before') {
        if (slot === 'skill') for (let i = 0; i < Math.min(3, count); i++) shock(api, i)
        if (slot === 'technique') for (let i = 0; i < count; i++) shock(api, i, true)
        if (slot === 'ult') {
          const live = new Set()
          for (let i = 0; i < count; i++) {
            if (api.eidolon >= 4 && !afflicted(api, 'Thunder', i)) shock(api, i)
            for (const dot of matching(api, 'Thunder', i)) live.add(dot)
          }
          for (const dot of live) dot.remaining += params[1]
        }
        if (api.eidolon >= 6 && afflicted(api, 'Thunder')) {
          api.addBuff({ key: 'serval:e6', stat: 'dmgBonus', value: 0.3 })
        }
        return
      }
      if (slot === 'basic' && api.eidolon >= 1 && count > 1) {
        const adjacent = Math.min(2, count - 1)
        const target =
          api.state.rng && adjacent === 2
            ? { position: 1 + Math.floor(uniform(api.state, 'serval:adjacent') * 2) }
            : { target: 'adjacent', count: 1 / adjacent }
        api.deal({ ...target, mult: params[0] * 0.6, dmgType: 'basic' }, 'Соседняя цель', api.entry)
      }
      const shocked = []
      for (let i = 0; i < count; i++) if (afflicted(api, 'Thunder', i)) shocked.push(i)
      if (shocked.length) {
        api.deal(
          { mult: api.skillOf('talent').params[0], positions: shocked, dmgType: 'additional' },
          'Талант Сервал',
          api.entry,
        )
        if (api.eidolon >= 2) api.gainEnergy(4 * shocked.length, api.index, { regen: true })
      }
    },
    onEnemyTurn(api) {
      if (!afflicted(api, 'Thunder')) api.removeBuff('serval:e6')
    },
  },
}

function resetFocus(api) {
  if (api.position === 0) api.removeBuff('serval:e6')
}
