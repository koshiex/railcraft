// https://www.prydwen.gg/star-rail/characters/guinaifen
// https://www.hoyolab.com/article/22638211
import { afflicted, apply, detonate, lands, prepare, technique } from './_dot.js'

function firekiss(api, position = 0) {
  const [base, , , value, duration, cap] = api.skillOf('talent').params
  if (!lands(api, 'Гуйнайфэнь · Огненный поцелуй', base, position)) return
  api.addDebuff(
    {
      key: 'gui:kiss',
      stat: 'vuln',
      value,
      duration,
      maxStacks: cap + Number(api.eidolon >= 6),
      label: 'Огненный поцелуй',
    },
    position,
  )
}

function update(api) {
  if (afflicted(api, 'Fire')) api.addBuff({ key: 'gui:fire', stat: 'dmgBonus', value: 0.2 })
  else api.removeBuff('gui:fire')
}

export const override = {
  patchKit: prepare,
  hooks: {
    onBattleStart(api) {
      api.advance(0.25)
    },
    onBattleReady: technique,
    onReinforcement: resetFocus,
    onRefocus: resetFocus,
    onEnemyTurn: update,
    onAnyActionStart: update,
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase !== 'after') return
      if (slot === 'technique') {
        for (let j = 0; j < params[1]; j++) firekiss(api, j % api.ctx.enemyCount)
      }
      if (slot === 'skill' || slot === 'basic') {
        const [, , chance, mult, duration] = api.skillOf('skill').params
        const count = slot === 'skill' ? Math.min(3, api.ctx.enemyCount) : 1
        // E1 resolves before the Burn and is checked on each recipient.
        if (slot === 'skill' && api.eidolon >= 1)
          for (let p = 0; p < count; p++) {
            if (lands(api, 'Гуйнайфэнь · снижение сопротивления эффектам', 1, p))
              api.addDebuff({ key: 'gui:e1', stat: 'effectResDown', value: 0.1, duration: 2 }, p)
          }
        for (let i = 0; i < count; i++) {
          if (!lands(api, 'Гуйнайфэнь · Горение', slot === 'basic' ? 0.8 : chance, i, 'burn')) continue
          const extra = api.eidolon >= 2 && afflicted(api, 'Fire', i) ? 0.4 : 0
          apply(api, 'Fire', i, mult + extra, duration)
        }
        update(api)
      }
      if (slot === 'ult') detonate(api, Array(api.ctx.enemyCount).fill(params[1]), 'Fire')
    },
    onDotDamage(api) {
      const owner = api.ctx.members[api.actor]
      if ((api.hit.element || owner.element) !== 'Fire' && owner.charId !== '1307') return
      if (api.eidolon >= 4 && api.actor === api.index && !api.hit.dotKey?.startsWith('break:')) {
        api.gainEnergy(2, api.index, { regen: true })
      }
      firekiss(api, api.dot?.position ?? api.hit.position)
    },
  },
}

function resetFocus(api) {
  // Re-evaluate on the next attack after all entry traces have resolved.
  if (!api.position) api.removeBuff('gui:fire')
}
