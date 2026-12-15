// https://www.prydwen.gg/star-rail/characters/robin
// https://news.17173.com/z/xqtd/content/05052024/102426804.shtml
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { freeControl } from '../enemy-effects.js'
import { recipient, seats } from '../recipients.js'

const timer = 'rb:concerto'

function signature(api) {
  const lc = api.member.member.lightcone
  if (String(lc?.id) === '23026') return api.ctx.data.lightcones[lc.id].params[(lc.superimposition || 1) - 1]
}

function startConcerto(api) {
  const [rate, spd, flat] = api.skill.params
  api.custom.conc = true
  api.custom.extra = 0
  const cone = signature(api)
  if (cone) {
    api.removeBuff('rb:cantillation')
    api.addBuff({ key: 'rb:coneAtk', stat: 'atkPct', value: cone[3], label: 'Каденция' })
    api.addBuff({ key: 'rb:coneDmg', stat: 'dmgBonus', value: cone[2], label: 'Каденция' }, 'team')
  }
  api.addBuff({ key: 'rb:atk', stat: 'atk', value: rate * api.stats().atk + flat, label: 'Концерт' }, 'team')
  api.addBuff({ key: 'rb:fua', stat: 'critDmg_fua', value: 0.25, label: 'Импровизация' }, 'team')
  if (api.eidolon >= 1) api.addBuff({ key: 'rb:e1', stat: 'resPen', value: 0.24 }, 'team')
  if (api.eidolon >= 2) api.addBuff({ key: 'rb:e2', stat: 'spdPct', value: 0.16 }, 'team')
  if (api.eidolon >= 4) {
    for (const seat of seats(api.state, api.ctx)) freeControl(recipient(api, seat))
    api.addBuff({ key: 'rb:e4', stat: 'effectRes', value: 0.5 }, 'team')
  }
  for (let j = 0; j < api.teamSize; j++) {
    if (j === api.index || (api.ctx.members[j].charId === '1223' && api.state.custom['1223'].charges > 0))
      continue
    api.advance(1, j)
  }
  // The countdown is a separate fixed-speed entity. Advances and SPD
  // changes to Robin herself cannot move the countdown.
  api.unit.nextAv = Number.MAX_SAFE_INTEGER
  api.addTimer({ id: timer, spd, name: 'Концерт' })
}

export const override = {
  patchKit(kit) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) s.effects = []
    skillBySlot(kit, 'ult').hits = []
    return kit
  },
  hooks: {
    onWaveStart(api) {
      if (api.ctx.opts.techniques)
        api.gainEnergy(api.skillOf('technique').params[1], api.index, { regen: true })
    },
    onBattleStart(api) {
      api.custom.conc = false
      api.advance(0.25)
      if (api.ctx.opts.techniques)
        api.gainEnergy(api.skillOf('technique').params[1], api.index, { regen: true })
      api.addBuff(
        {
          key: 'rb:talent',
          stat: 'critDmg',
          value: api.skillOf('talent').params[0],
          label: 'Тональный резонанс',
        },
        'team',
      )
    },
    ultReady(api) {
      return !api.custom.conc && !api.unit.inTurn && api.energyReady
    },
    onTimer(api) {
      if (api.timer.id !== timer) return
      api.custom.conc = false
      api.removeTimer(timer)
      for (const key of ['rb:atk', 'rb:fua', 'rb:e1', 'rb:e2', 'rb:e4', 'rb:coneAtk', 'rb:coneDmg']) {
        api.removeBuff(key, 'team')
      }
      api.unit.nextAv = api.av()
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'ult') startConcerto(api)
      if (api.skill.slot === 'skill') {
        const [value, duration] = api.skill.params
        api.addBuff(
          { key: 'rb:aria', stat: 'dmgBonus', value, duration, tickOnCaster: true, label: 'Ария' },
          'team',
        )
        api.gainEnergy(5, api.index, { regen: true })
      }
    },
    onAnyActionStart(api) {
      if (!api.isAttack) return
      const cone = signature(api)
      if (cone)
        api.addBuff({
          key: 'rb:cantillation',
          stat: 'energyRegen',
          value: cone[0],
          maxStacks: cone[1],
          label: 'Напев',
        })
    },
    onAnyAction(api) {
      if (!api.isAttack) return
      // The talent includes Robin's own Basic. Additional damage is not
      // another attack and cannot trigger a second talent or follow-up.
      const energy = api.skillOf('talent').params[1] + Number(api.eidolon >= 2)
      api.gainEnergy(energy, api.index, { regen: true })
      if (!api.custom.conc || api.actor === api.index) return
      const p = api.skillOf('ult').params
      const extra = api.eidolon >= 6 && api.custom.extra++ < 8 ? 4.5 : 0
      api.deal(
        { mult: p[3], dmgType: 'ult', additional: true, fixedCrit: { rate: p[4], dmg: p[5] + extra } },
        'Концерт · дополнительный урон',
      )
    },
  },
}
