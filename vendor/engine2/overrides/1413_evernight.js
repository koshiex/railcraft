// https://hsr.keqingmains.com/evernight/
// https://www.prydwen.gg/star-rail/characters/march-7th-evernight
import { skillBySlot } from './_util.js'
import { consumeHp } from './1205_blade.js'
import { cone, dismiss, drainSprite, memoAction, prepare, restore, spirit, summon } from './_memory.js'

const timer = 'evernight:evey'

function collect(api, points) {
  const c = api.custom
  c.memoria += points + (api.eidolon >= 2 ? 2 : 0)
  if (c.sprite && c.memoria >= api.skillOf('talent').params[5] && !c.advanced) {
    api.advanceTimer(timer, 1)
    c.advanced = true
  }
}

function gain(api) {
  api.gainEnergy(5, api.index, { regen: true })
  collect(api, 1)
}

function lost(api, event) {
  if (event.target !== api.index) return
  const [points, value, duration] = api.skillOf('talent').params
  api.addBuff({ key: 'eve:loss', stat: 'critDmg', value, duration })
  collect(api, points)
}

function drain(api, pet) {
  if (pet) {
    const t = spirit(api)
    drainSprite(api, t, 0.05 * t.pool.hpRatio)
  } else consumeHp(api, api.index, 0.05 * (api.custom.hpRatio ?? 1))
  api.addBuff({ key: 'eve:night', stat: 'critDmg', value: 0.15, duration: 2 })
}

function callEvey(api) {
  const [, , , spd, hp] = api.skillOf('talent').params
  summon(api, 'evey', hp)
  api.addBuff({ key: 'eve:pair', stat: 'dmgBonus', value: api.member.ch.memory[3][0] })
  api.addTimer({ id: timer, name: 'Дух Темени', spd, av: api.av() })
}

function buffSpirits(api) {
  const [pct, duration] = api.skillOf('skill').params
  const count = api.ctx.members.filter((m) => m.ch.path === 'Memory').length
  const extra = [0, 0.05, 0.15, 0.5, 0.65][count]
  const value = api.stats().critDmg * (pct + (api.custom.ode?.[2] || 0)) + extra
  api.addBuff({ key: 'eve:dream', stat: 'critDmg_memo', value, duration, tickOnCaster: true }, 'team')
}

function useSpirit(api) {
  const c = api.custom
  const kit = api.member.ch.memory
  const burst = c.memoria >= kit[7][2]
  const lc = cone(api, '23049')
  if (lc) {
    api.addBuff({ key: 'eve:coneDefense', stat: 'defIgnore_memo', value: lc[1] }, 'team')
    api.addBuff({ key: 'eve:coneDamage', stat: 'dmgBonus', value: lc[2] })
  }
  drain(api, true)
  gain(api)
  const ratio = spirit(api).max / api.stats().hp
  if (!burst) {
    const [base, extra, interval, after] = kit[1]
    const mult = ratio * (base + Math.floor(c.memoria / interval) * extra)
    memoAction(api, 'Дух Темени · Воспоминание', [{ mult }], 20, { main: 30 }, 'evey')
    collect(api, after)
    return
  }
  const consumed = c.memoria
  const [main, other] = kit[7]
  const bonus = 1 + (c.ode?.[0] || 0)
  memoAction(
    api,
    'Дух Темени · Рассеивание',
    [
      { mult: ratio * consumed * (main - other), finalMultiplier: bonus },
      { mult: ratio * consumed * other, target: 'aoe', finalMultiplier: bonus },
    ],
    10,
    { main: 30, aoe: 60 },
    'dew',
  )
  c.memoria = 0
  c.advanced = false
  c.riddle = Math.max(0, c.riddle - 1)
  const [base, perPoint, max] = kit[6]
  api.addBuff({ key: 'eve:spd', stat: 'spdPct', value: base + perPoint * Math.min(consumed, max) })
  api.gainSP(1)
  const evey = spirit(api)
  drainSprite(api, evey, evey.pool.hpRatio)
  dismiss(api)
  api.removeTimer(timer)
  api.removeBuff('eve:pair')
  if (api.eidolon >= 6) collect(api, Math.floor(consumed * 0.3))
  if (lc) api.gainEnergy(lc[3], api.index, { regen: true })
}

export const override = {
  patchKit(kit, member) {
    prepare(kit, member, [1, 7])
    const ult = skillBySlot(kit, 'ult')
    // Ultimate damage comes from Evey, whose initial HP is half of
    // Evernight's. Independent flat HP bonuses are applied at cast time.
    ult.params = ult.params.map(([mult, ...rest]) => [mult * 0.5, ...rest])
    ult.hits[0].asMemo = true
    return kit
  },
  hooks: {
    onSpriteDefeated(api) {
      dismiss(api)
      api.removeTimer(timer)
      api.removeBuff('eve:pair')
      api.custom.advanced = false
      api.addBuff({ key: 'eve:spd', stat: 'spdPct', value: api.member.ch.memory[6][0] })
    },
    onBattleStart(api) {
      Object.assign(api.custom, { sprite: null, memoria: 0, riddle: 0, advanced: false })
      api.gainEnergy(70, api.index, { regen: true })
      collect(api, 1)
      api.addBuff({ key: 'eve:rate', stat: 'critRate', value: 0.35 })
      if (api.eidolon >= 1) {
        const value = [0, 0.5, 0.3, 0.25, 0.2, 0.2][api.ctx.enemyCount]
        api.addBuff({ key: 'eve:e1', stat: 'finalBonus_memo', value }, 'team')
      }
      if (api.eidolon >= 2) api.addBuff({ key: 'eve:e2', stat: 'critDmg', value: 0.4 })
      if (api.eidolon >= 6) api.addBuff({ key: 'eve:e6', stat: 'resPen', value: 0.2 }, 'team')
      callEvey(api)
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques) {
        collect(api, 1)
        buffSpirits(api)
      }
    },
    onHpLoss: lost,
    onSpriteHpLoss: lost,
    onTurnStart(api) {
      api.removeBuff('eve:spd')
      if (!api.custom.riddle) {
        api.removeBuff('eve:riddle')
        api.removeBuff('eve:vuln', 'enemy')
      }
    },
    actions(api) {
      return api.defaults
    },
    onAnyActionStart(api) {
      if (api.code === 'M' && api.actor !== api.index) gain(api)
      if (api.eidolon >= 4 && (api.code === 'M' || (api.actor === api.index && api.code === 'Q'))) {
        api.addBuff(
          { key: 'eve:e4', stat: 'weaknessBreakEfficiency', value: api.actor === api.index ? 0.5 : 0.25 },
          api.actor,
        )
      }
    },
    onAnyAction(api) {
      if (api.eidolon >= 4) api.removeBuff('eve:e4', api.actor)
    },
    onAction(api) {
      const c = api.custom
      const { slot, params } = api.skill
      if (slot === 'memo') return
      if (api.phase === 'before') {
        drain(api, false)
        gain(api)
        if (slot === 'skill') {
          consumeHp(api, api.index, params[5] * (c.hpRatio ?? 1))
          if (c.sprite) {
            const t = spirit(api)
            restore(api, t, params[3] * t.max)
          } else callEvey(api)
          buffSpirits(api)
          collect(api, params[2] + (api.getBuff('eve:riddle') ? params[4] : 0))
        }
        if (slot === 'ult') {
          if (!c.sprite) callEvey(api)
          const delta = spirit(api).max / api.stats().hp - 0.5
          if (delta > 0)
            api.deal(
              { scaling: 'hp', mult: params[0] * 2 * delta, target: 'aoe', dmgType: 'ult', asMemo: true },
              'Дополнительное HP духа',
              api.entry,
            )
        }
      } else {
        if (slot === 'ult') {
          c.riddle += params[1] + (api.eidolon >= 2 ? 2 : 0)
          api.addBuff({ key: 'eve:riddle', stat: 'dmgBonus', value: params[2] })
          api.addDebuff({ key: 'eve:vuln', stat: 'vuln', value: params[3] })
        }
        if (c.ode && (slot === 'skill' || slot === 'ult')) collect(api, c.ode[1])
      }
    },
    onOde(api, p) {
      api.custom.ode = p
      if (api.getBuff('eve:dream')) buffSpirits(api)
    },
    onTimer(api) {
      if (api.timer.id === timer && api.custom.sprite) useSpirit(api)
    },
  },
}
