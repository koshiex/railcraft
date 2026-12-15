// https://www.prydwen.gg/star-rail/characters/robin-summeretto
// https://www.taptap.cn/moment/841569530651083483?group_id=311675
import { freeControl } from '../enemy-effects.js'
import {
  recall,
  cone,
  directDamage,
  dismiss,
  memoAction,
  prepare,
  restore,
  spirit,
  summon,
} from './_memory.js'

const birds = 'summer:songbirds'
const countdown = 'summer:countdown'

function birdSpeed(api) {
  const p = api.skillOf('talent').params
  const e4 = api.eidolon >= 4 ? 0.2 + api.custom.vibes * 0.005 : 0
  const bonus = api.getBuff('summer:cone')?.value || 0
  return api.member.panel.spd * p[1] * (1 + bonus + e4)
}

function update(api) {
  const c = api.custom
  if (!c.sprite) return
  const p = api.skillOf('talent').params
  const memo = api.member.ch.memory[3]
  const members = c.fever || c.vibes >= p[6] ? 3 : c.vibes >= p[5] ? 2 : 1
  api.addDebuff({ key: 'summer:vuln', stat: 'vuln', value: memo[members + 1], label: 'Летний ансамбль' })
  if (members < 3) return
  if (!c.fever) {
    c.fever = true
    freeControl(api)
    recall(api)
    if (api.eidolon >= 4) c.vibes = Math.min(c.max, c.vibes + 12)
    if (api.eidolon >= 6 && !c.played) api.gainEnergy(140)
    c.played = true
    api.unit.nextAv = Number.MAX_SAFE_INTEGER
    api.addTimer({ id: birds, spd: birdSpeed(api), name: 'Летний ансамбль' })
    api.addTimer({ id: countdown, spd: memo[8], name: 'Финал выступления' })
  }
  if (api.eidolon >= 4) api.setTimerSpd(birds, birdSpeed(api))
  api.addBuff({ key: 'summer:zone', stat: 'defIgnore', value: p[7] + c.vibes * p[8] }, 'team')
  api.addBuff({ key: 'summer:boost', stat: 'dmgBonus', value: memo[0] + c.vibes * memo[1] })
}

function offstage(api) {
  api.removeTimer(birds)
  api.removeTimer(countdown)
  dismiss(api)
  api.removeBuff('summer:vuln', 'enemy')
  api.removeBuff('summer:zone', 'team')
  api.removeBuff('summer:boost')
  api.custom.fever = false
  api.custom.record = 0
  api.unit.nextAv = api.av() + ((1 - api.member.ch.memory[6][0]) * 10000) / api.stats().spd
}

function vibes(api, amount, source) {
  const c = api.custom
  const bonus = api.eidolon >= 2 && !c.playedThisTurn && source != null ? 2 : 0
  c.vibes = Math.min(c.max, c.vibes + amount + bonus)
  if (source != null) {
    if (!c.playedThisTurn && c.groove > 0) {
      c.groove--
      api.gainEnergy(3)
    }
    c.playedThisTurn = true
    const attack = api.stats(source).atk > api.stats().atk
    const stat = attack ? 'atk' : 'critDmg'
    const value = attack ? api.stats().hp * (0.16 + c.vibes * 0.004) : 0.4 + c.vibes * 0.015
    api.addBuff({ key: 'summer:' + stat, stat, value, duration: 2, label: 'Аккорд' }, source)
  }
  update(api)
}

function newTurn(api) {
  api.custom.playedThisTurn = false
  api.custom.healers = {}
}

function healed(api, source, received) {
  if (source === api.index) return
  const c = api.custom
  if (!c.healers[source]) {
    c.healers[source] = true
    vibes(api, 1, source)
  }
  if (received) c.groove = 12
}

function guest(api) {
  const j = api.member.allyTarget
  if (j < 0 || j === api.index) return
  const [advance, duration, energy] = api.skill.params
  api.advance(advance, j)
  api.gainEnergy(energy * api.ctx.members[j].energyMax, j)
  api.removeBuff('summer:guest', 'team')
  api.addBuff(
    {
      key: 'summer:guest',
      stat: 'specialGuest',
      value: 1,
      duration,
      tickOnCaster: true,
      label: 'Особый гость',
    },
    j,
  )
  if (cone(api, '23063')) api.gainSP(1)
}

export const override = {
  patchKit(kit, member, ctx) {
    if (member.eidolon >= 6)
      ctx.warnings.push(
        'Зарянка Яснопея E6 получает энергию от отсчёта без отдельного накопителя второй сверхспособности.',
      )
    return prepare(kit, member, [1])
  },
  hooks: {
    onSpriteDefeated: offstage,
    onBattleStart(api) {
      const max = api.skillOf('talent').params[4] + (api.eidolon >= 2 ? 20 : 0)
      Object.assign(api.custom, { sprite: null, vibes: 0, fever: false, max, record: 0, groove: 0 })
      newTurn(api)
      api.addBuff({ key: 'summer:crit', stat: 'critRate', value: 0.5 })
      if (api.eidolon >= 2) api.addBuff({ key: 'summer:e2', stat: 'resPen', value: 0.18 }, 'team')
      if (api.ctx.opts.techniques) {
        const [n, value, advance] = api.skillOf('technique').params
        api.advance(advance)
        api.addBuff({ key: 'summer:tech', stat: 'dmgBonus', value, duration: 2 }, 'team')
        vibes(api, n)
      }
      const lc = cone(api, '23063')
      if (lc) {
        api.addBuff(
          { key: 'summer:cone', stat: 'spdPct', value: lc[2], duration: lc[3], tickOnCaster: true },
          'team',
        )
        api.advance(lc[1])
      }
    },
    onBattleReady(api) {
      if (api.getBuff('avent:wager') || api.getBuff('march:e2')) api.custom.groove = 12
    },
    onAnyTurnStart: newTurn,
    onEnemyAttack: newTurn,
    onAnyTurnEnd(api) {
      if (api.custom.fever) api.unit.nextAv = Number.MAX_SAFE_INTEGER
    },
    onTurnStart(api) {
      if (api.custom.fever) api.unit.custom._skipTurn = true
    },
    ultReady(api) {
      return api.energyReady && api.teamSize > 1 && api.member.allyTarget !== api.index
    },
    onRestored(api, event) {
      healed(api, event.source, event.target === api.index)
    },
    onAction(api) {
      if (api.phase !== 'after') return
      if (api.skill.slot === 'ult') guest(api)
      if (api.skill.slot !== 'skill') return
      const [pct, points] = api.skill.params
      if (api.custom.sprite) {
        recall(api)
        const t = spirit(api)
        restore(api, t, t.max * pct)
        vibes(api, points)
      } else {
        summon(api, 'songbirds', api.skillOf('talent').params[0])
        api.gainEnergy(api.member.ch.memory[5][0], api.index, { regen: true })
        update(api)
      }
    },
    onAnyAction(api) {
      const m = api.actorMember
      const slot = api.skill.slot
      if (m.charId === '1304' && (slot === 'skill' || api.isFua || (slot === 'ult' && m.eidolon >= 1))) {
        healed(api, api.actor, true)
      }
      if (m.charId === '1001' && slot === 'skill') healed(api, api.actor, m.allyTarget === api.index)
      if (!api.isAttack || api.code === 'T') return
      const c = api.custom
      if (api.eidolon >= 1 && c.sprite) {
        c.record += directDamage(api.entry)
        if (api.actor === api.index && api.code === 'M') {
          api.deal(
            { scaling: 'true', mult: 0.11 + c.vibes * 0.001, ref: c.record, dmgType: 'true' },
            'Запись выступления',
            api.entry,
          )
          c.record *= 0.5
        }
      }
      const count = api.skill.hits.some((h) => h.asMemo) && api.skill.hits.some((h) => !h.asMemo) ? 2 : 1
      const guestBonus = api.getBuff('summer:guest', api.actor) ? 2 : 0
      vibes(api, count * (1 + guestBonus), api.actor)
    },
    onTimer(api) {
      const c = api.custom
      if (!c.fever) return
      newTurn(api)
      if (api.timer.id === birds) {
        const ratio = spirit(api).max / api.stats().hp
        const mult = ratio * api.member.ch.memory[1][1] * (api.eidolon >= 6 ? 2 : 1)
        memoAction(api, 'Летний ансамбль · Квартет', [{ target: 'aoe', mult }], 20, { aoe: 30 }, 'birds')
      } else if (api.timer.id === countdown) {
        const p = api.member.ch.memory[3]
        c.vibes = Math.max(0, c.vibes - Math.max(p[5], Math.floor(c.vibes * p[9])))
        if (api.eidolon >= 6) api.gainEnergy(140)
        if (c.vibes === 0) offstage(api)
        else update(api)
      }
    },
  },
}
