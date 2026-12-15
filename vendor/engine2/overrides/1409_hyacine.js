// https://www.prydwen.gg/star-rail/characters/hyacine
// https://www.taptap.cn/moment/674145411430091159
// https://ol.3dmgame.com/gl/305887_2.html
import { dismiss, drainSprite, memoAction, party, prepare, restore, summon } from './_memory.js'

function rain(api) {
  return api.getBuff('hya:rain') !== null
}

function opening(api) {
  const [pct, flat, value, duration] = api.skillOf('technique').params
  healTeam(api, pct, flat)
  api.addBuff({ key: 'hya:tech', stat: 'hpPct', value, duration, label: 'Техника Гиацины' }, 'team')
  speedBonus(api)
}

function speedBonus(api) {
  const speed = api.stats().spd
  const n = Math.max(0, Math.min(200, Math.floor(speed - 200)))
  if (speed > 200) api.addBuff({ key: 'hya:hp', stat: 'hpPct', value: 0.2 })
  else api.removeBuff('hya:hp')
  if (n > 0) {
    api.addBuff({ key: 'hya:heal', stat: 'outgoingHeal', value: n * 0.01 })
    if (api.eidolon >= 4) api.addBuff({ key: 'hya:e4', stat: 'critDmg', value: n * 0.02 })
  } else {
    api.removeBuff('hya:heal')
    api.removeBuff('hya:e4')
  }
}

function callIca(api) {
  if (api.custom.sprite) return
  summon(api, 'ica', api.skillOf('talent').params[0])
  const [regular, first] = api.member.ch.memory[5]
  api.gainEnergy(regular + (api.custom.called ? 0 : first), api.index, { regen: true })
  api.custom.called = true
  if (api.eidolon >= 6) api.addBuff({ key: 'hya:e6', stat: 'resPen', value: 0.2 }, 'team')
}

function heal(api, target, base) {
  const bonus = api.custom.sky ? api.custom.tallyBonus : 0
  api.custom.tally += restore(api, target, base) * (1 + bonus)
  if (!api.custom.sprite) return
  const [, , value, duration, maxStacks] = api.skillOf('talent').params
  api.addBuff({ key: 'hya:boost', stat: 'dmgBonus_memo', value, maxStacks, label: 'Урон Ики' })
  api.custom.boostTurns = duration
}

function healTeam(api, percent, flat, petPercent = percent, petFlat = flat) {
  const hp = api.stats().hp
  for (const target of party(api)) {
    const base = target.kind === 'ica' ? hp * petPercent + petFlat : hp * percent + flat
    heal(api, target, base)
  }
}

function trackLoss(api, loss) {
  if (loss.kind === 'ica') return
  if (api.custom.sprite) api.custom.pending[loss.kind ? 'm' + loss.target : loss.target] = true
  if (api.eidolon >= 2 && !loss.kind) {
    api.addBuff({ key: 'hya:e2', stat: 'spdPct', value: 0.3, duration: 2 }, loss.target)
  }
}

function respond(api) {
  const pending = api.custom.pending
  if (!api.custom.sprite || !Object.keys(pending).length) return
  api.custom.pending = {}
  const allies = party(api)
  const ica = allies.find((t) => t.kind === 'ica')
  // Simultaneous HP losses cost 4% of Ica's max HP only once.
  const [cost, pct, flat, rainPct, rainFlat] = api.member.ch.memory[3]
  drainSprite(api, ica, cost)
  const hp = api.stats().hp
  for (const target of allies) {
    if (pending[target.key]) heal(api, target, hp * pct + flat)
  }
  if (rain(api)) healTeam(api, rainPct, rainFlat)
  if (ica.pool.hpRatio <= 0) endIca(api)
}
function endIca(api) {
  api.custom.pending = {}
  dismiss(api)
  api.removeBuff('hya:e6', 'team')
  api.removeBuff('hya:boost')
  api.advance(api.member.ch.memory[6][0])
}

function icaAttack(api) {
  const c = api.custom
  const [ratio, cleared] = api.member.ch.memory[1]
  const hp = api.stats().hp
  const hits = [{ mult: (c.tally * ratio) / hp, target: 'aoe' }]
  c.tally *= 1 - (api.eidolon >= 6 ? 0.12 : cleared)
  memoAction(api, 'Ика · Прочь, тучи!', hits, 5, { aoe: 30 }, 'ica')
  if (--c.boostTurns <= 0) api.removeBuff('hya:boost')
}

export const override = {
  patchKit(kit, member) {
    return prepare(kit, member, [1])
  },
  hooks: {
    onSpriteDefeated: endIca,
    onBattleStart(api) {
      Object.assign(api.custom, { tally: 0, sprite: null, pending: {}, boostTurns: 0 })
      api.addBuff({ key: 'hya:crit', stat: 'critRate', value: 1 })
      api.addBuff({ key: 'hya:res', stat: 'effectRes', value: 0.5 })
      speedBonus(api)
    },
    onBattleReady(api) {
      // Netherwing must be present when the opening heal is converted
      // into HP. Never let the ordering of the four team slots decide.
      if (api.ctx.opts.techniques && !api.state.custom['1407']?.opening) opening(api)
    },
    onEnemyAttack: respond,
    onHpLoss: trackLoss,
    onSpriteHpLoss: trackLoss,
    onAnyTurnStart(api) {
      speedBonus(api)
      respond(api)
    },
    onAnyTurnEnd: speedBonus,
    onAction(api) {
      const slot = api.skill.slot
      if (!['basic', 'skill', 'ult'].includes(slot)) return
      if (api.phase === 'before') {
        speedBonus(api)
        if (slot !== 'basic') callIca(api)
        return
      }
      const p = api.skill.params
      if (slot === 'skill') healTeam(api, p[0], p[1], p[2], p[3])
      if (slot === 'ult') {
        healTeam(api, p[0], p[1], p[5], p[6])
        const state = { duration: p[4], tickOnCaster: true, label: 'После дождя' }
        api.addBuff(
          { ...state, key: 'hya:rain', stat: 'hpPct', value: p[2] + (api.eidolon >= 1 ? 0.5 : 0) },
          'team',
        )
        api.addBuff({ ...state, key: 'hya:flat', stat: 'hp', value: p[3] }, 'team')
      }
      if (slot !== 'basic' && api.custom.sky) api.custom.sky--
      speedBonus(api)
    },
    onActionResolved(api) {
      if (api.skill.slot === 'technique' && api.ctx.members[api.actor].charId === '1407') opening(api)
      respond(api)
      if (!rain(api)) return
      if (api.eidolon >= 1 && api.isAttack) {
        const t = party(api).find((x) => x.i === api.actor && (api.code === 'M' ? x.kind : !x.kind))
        if (t) heal(api, t, api.stats().hp * 0.08)
      }
      if (api.actor === api.index && api.custom.sprite && ['basic', 'skill', 'ult'].includes(api.skill.slot))
        icaAttack(api)
    },
  },
}
