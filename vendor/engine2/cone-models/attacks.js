import { store, ownAttack, actionType, turnId, spentEnergy, randomTarget } from './common.js'
import { countDebuffs, perEnemy } from '../equipment.js'
import { consumeHp } from '../health.js'
import { roll } from '../random.js'
import { affectedPositions } from '../targets.js'

export const attackRules = {}

// Extra damage does not constitute a separate attack and cannot recursively
// trigger onAnyAction. The equipped unit owns the additional hit.
function extraDamage(api, mult, label, position) {
  api.deal({ scaling: 'atk', mult, dmgType: 'additional', position }, label, api.entry)
}
attackRules[20018] = {
  events: (p) => ({
    onAnyAction(api) {
      if (api.actor !== api.index) return
      const c = store(api)
      const type = actionType(api.skill.slot)
      if (type === 'skill') c.ready = true
      if (type === 'basic' && api.isAttack && c.ready) {
        c.ready = false
        extraDamage(api, p[0], 'Скрытая тень')
      }
    },
  }),
}
attackRules[21029] = {
  events: (p) => ({
    onAnyAction(api) {
      if (ownAttack(api) && ['basic', 'skill'].includes(actionType(api.skill.slot)))
        extraDamage(api, p[0], 'Мы ещё встретимся', randomTarget(api, 'Мы ещё встретимся'))
    },
  }),
}

attackRules[21024] = {
  events: (p) => {
    function equip(api) {
      api.addBuff({ key: 'lc:river:speed', stat: 'spdPct', value: p[0] })
      api.addBuff({ key: 'lc:river:damage', stat: 'dmgBonus', value: p[1] })
    }
    return {
      onBattleStart: equip,
      onHpLoss(api, e) {
        if (e.target !== api.index || !e.attacked) return
        api.removeBuff('lc:river:speed')
        api.removeBuff('lc:river:damage')
        store(api).until = api.unit.turns + 1
      },
      onAnyTurnEnd(api) {
        if (api.actor === api.index && api.unit.turns === store(api).until) equip(api)
      },
    }
  },
}
attackRules[21047] = {
  skip: [1],
  events: (p) => {
    function refresh(api) {
      const c = store(api)
      if (c.last === turnId(api)) return
      c.last = turnId(api)
      api.addBuff({ key: 'lc:shadowed', stat: 'spdPct', value: p[1], duration: p[2] })
    }
    return {
      onBattleStart: refresh,
      onDamage(api) {
        if (api.actor === api.index && (api.type === 'break' || api.type === 'superBreak')) refresh(api)
      },
    }
  },
}
attackRules[21005] = {
  events: (p) => ({
    onAnyActionStart(api) {
      const type = actionType(api.skill.slot)
      if (!ownAttack(api) || !type) return
      api.addBuff({ key: 'lc:moles:' + type, stat: 'atkPct', value: p[0] })
    },
  }),
}
// A grouped follow-up has a single damage multiplier but several
// independent hit rolls. Weight intra-attack stacks by their actual damage
// shares, retaining the adjusted shares for the report's crit sampling.
const rolls = (f) => f.critWeights?.length ?? f.rolls
function reweight(f, values) {
  const portions = f.critWeights.map((w, i) => w * values[i])
  const sum = portions.reduce((a, b) => a + b, 0)
  if (sum > 0) f.critWeights = portions.map((v) => v / sum)
  return sum
}
const swordplay = 'lc:swordplay'
const swordHit = (h) =>
  ['basic', 'skill', 'ult', 'fua', 'technique'].includes(h.dmgType) && !h.additional && h.mult
function resetSword(api) {
  delete store(api).swordTarget
  api.removeBuff(swordplay)
}
function defender(api, position) {
  return api.state.field?.slots[position] ?? position
}
attackRules[21010] = {
  events: (p) => ({
    onReinforcement(api) {
      if (store(api).swordTarget === defender(api, api.position)) resetSword(api)
    },
    onFormationChange(api) {
      if (api.state.field && !api.state.field.slots.includes(store(api).swordTarget)) resetSword(api)
    },
    onBeforeHit(api) {
      if (!swordHit(api.hit)) return
      const h = api.hit
      const positions = h.positions ?? affectedPositions(api.ctx.enemyCount, h.target, h.position)
      if (!positions.length) return
      const c = store(api)
      // Each simultaneous recipient is a different defender. The
      // aggregated techniques have no recorded internal hit order.
      if (positions.length > 1 || c.swordTarget !== defender(api, positions[0])) resetSword(api)
      c.swordTarget = defender(api, positions.at(-1))
    },
    onHit(api, event, original) {
      const f = api.result.factors
      if (!swordHit(api.hit) || !f) return
      const previous = api.getBuff(swordplay)?.stacks ?? 0
      const multiple = api.result.positions?.length > 1
      api.addBuff({ key: swordplay, stat: 'dmgBonus', value: p[0], maxStacks: p[1] })
      if (multiple || previous >= p[1]) return
      if (rolls(f) > 1) api.setStacks(swordplay, previous + rolls(f))
      if (!f.critWeights || !f.bonus) return
      const initial = f.bonus
      f.bonus = reweight(
        f,
        f.critWeights.map((_, n) => initial + p[0] * Math.min(n, p[1] - previous)),
      )
      return ((original ?? api.result.total) * f.bonus) / initial
    },
  }),
  note: 'Бонус растёт при попаданиях по одной цели. Со сменой цели сбрасывается до удара. Для массовой техники последней считаем последнюю задетую цель в отчёте.',
}

const expectedCrit =
  'В сериях стаки зависят от фактических критических попаданий. В обычном расчёте берётся их ожидаемое число с учётом предела.'
function critChance(api, factors) {
  if (api.ctx.opts.critMode === 'always') return 1
  return api.ctx.opts.critMode === 'never' ? 0 : factors.chance
}
// For a sampled multi-hit action, the outcome of one roll changes the
// next CRIT DMG value. Consume the engine's normal crit stream exactly
// once. sampleHit skips groups with an already-resolved critCount.
function sampledVictor(api, p, f, c, original) {
  const previous = c.victor ?? 0
  const count = f.critWeights?.length ?? Math.max(1, Math.round(f.rolls))
  const channel = 'crit:' + api.member.charId
  let hits = 0,
    bonus = 0
  for (let i = 0; i < count; i++) {
    if (!roll(api.state, channel, f.chance)) continue
    const gained = Math.min(p[2] - previous, hits)
    bonus += (f.critWeights?.[i] ?? 1 / count) * (f.critDmg + p[1] * gained)
    hits++
  }
  if (hits) {
    c.victor = Math.min(p[2], previous + hits)
    api.addBuff({ key: 'lc:victor', stat: 'critDmg', value: p[1] * c.victor })
  }
  const ratio = (1 + bonus) / f.crit
  f.crit = 1 + bonus
  f.critCount = hits
  api.result.per *= ratio
  api.result.total = (original ?? api.result.total) * ratio
  return api.result.total
}

attackRules[21037] = {
  skip: [1],
  events: (p) => ({
    onHit(api, event, original) {
      const f = api.result.factors
      if (!f || api.hit.dmgType === 'dot') return
      const chance = critChance(api, f)
      if (chance === 0) return
      const c = store(api)
      if (api.state.rng && api.ctx.opts.critMode === 'expected') return sampledVictor(api, p, f, c, original)
      // Distribution of successes, with the right tail folded into maxStacks.
      const mass = (c.mass ??= [1, ...Array(p[2]).fill(0)])
      const expected = () => mass.reduce((v, x, i) => v + x * i, 0)
      const initial = expected()
      if (initial >= p[2]) return
      const count = rolls(f)
      const cd = []
      for (let n = 0; n < count; n++) {
        if (f.critWeights) cd.push(f.critDmg + p[1] * (expected() - initial))
        const r = chance * Math.min(1, count - n)
        for (let k = p[2]; k >= 1; k--) mass[k] = mass[k] * (k === p[2] ? 1 : 1 - r) + mass[k - 1] * r
        mass[0] *= 1 - r
      }
      api.addBuff({ key: 'lc:victor', stat: 'critDmg', value: p[1] * expected() })
      if (!f.critWeights) return
      const before = f.crit
      f.critDmg = reweight(f, cd)
      f.crit = 1 + chance * f.critDmg
      return ((original ?? api.result.total) * f.crit) / before
    },
    onAnyTurnEnd(api) {
      if (api.index !== api.actor) return
      delete store(api).mass
      delete store(api).victor
      api.removeBuff('lc:victor')
    },
  }),
  note: expectedCrit,
}
attackRules[23012] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (!ownAttack(api)) return
      const c = store(api)
      if (api.unit.turns < (c.ready ?? 0)) return
      let allCrit = 1
      for (const hit of api.entry.hits) {
        if (hit.charId !== api.member.charId || !hit.factors || !['basic', 'skill'].includes(hit.type))
          continue
        const chance = critChance(api, hit.factors)
        const count = rolls(hit.factors)
        if (api.state.rng && chance > 0 && chance < 1)
          allCrit *= Number(hit.factors.critCount >= Math.max(1, Math.round(count)))
        else allCrit *= chance ** count
      }
      if (allCrit >= 1) return
      c.ready = api.unit.turns + p[3]
      api.addBuff({ key: 'lc:slumber', stat: 'critRate', value: p[1] * (1 - allCrit), duration: p[2] })
    },
  }),
  note: 'Бонус применяется после атаки. В сериях учитываются реальные некритические попадания, в обычном расчёте их вероятность.',
}
attackRules[22008] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (api.actor === api.index && api.isFua)
        api.addBuff({ key: 'lc:race', stat: 'critDmg', value: p[1], duration: p[2], maxStacks: p[3] })
    },
  }),
}
attackRules[23016] = {
  skip: [2],
  events: (p) => ({
    onAnyAction(api) {
      if (api.actor === api.index && api.isFua)
        api.addDebuff({ key: 'lc:tame', stat: 'critDmg', value: p[2], maxStacks: p[3] })
    },
  }),
}
attackRules[23020] = {
  skip: [1, 2, 3],
  live: (p) => [
    ['critDmg', p[1], perEnemy((s, ctx, enemy, i, st, owner, pos) => Math.min(p[2], countDebuffs(st, pos)))],
  ],
  events: (p) => ({
    onAnyActionStart(api) {
      if (!ownAttack(api) || api.skill.slot !== 'ult') return
      api.addBuff({ key: 'lc:baptism:damage', stat: 'dmgBonus', value: p[3], duration: p[5] })
      api.addBuff({ key: 'lc:baptism:def', stat: 'defIgnore_fua', value: p[4], duration: p[5] })
    },
  }),
}

attackRules[23031] = {
  skip: [1],
  events: (p) => ({
    onAnyActionStart(api) {
      if (api.actor === api.index && api.isFua)
        api.addBuff({ key: 'lc:luminflux', stat: 'defIgnore_ult', value: p[1], maxStacks: p[2] })
    },
    onAnyTurnEnd(api) {
      if (api.actor !== api.index) return
      const n = api.getBuff('lc:luminflux')?.stacks ?? 0
      if (n > 1) api.setStacks('lc:luminflux', n - 1)
      else if (n) api.removeBuff('lc:luminflux')
    },
  }),
}
attackRules[23046] = {
  skip: [1, 2],
  events: (p) => ({
    onBattleStart(api) {
      if (api.ctx.battle.maxSP >= p[1]) api.addBuff({ key: 'lc:ideals', stat: 'atkPct', value: p[2] })
    },
    onAction(api) {
      if (api.phase === 'after' && actionType(api.skill.slot) === 'skill')
        api.addBuff({ key: 'lc:hell', stat: 'atkPct', value: p[3], maxStacks: p[4] })
    },
  }),
}
attackRules[23056] = {
  skip: [1, 2],
  events: (p) => {
    function umbra(api) {
      api.addBuff({ key: 'lc:umbra', stat: 'atkPct', value: p[3], duration: p[2] })
      api.addDebuff({ key: 'lc:umbra:vuln', stat: 'vuln', value: p[4], duration: p[2], tickOnCaster: true })
    }
    return {
      onBattleStart: umbra,
      onAnyAction(api) {
        if (api.actor !== api.index || !api.isFua) return
        const c = store(api)
        c.fua = ((c.fua ?? 0) + 1) % p[1]
        if (c.fua === 0) umbra(api)
      },
    }
  },
}
attackRules[23039] = {
  skip: [1, 2],
  events: (p) => ({
    onBattleStart(api) {
      api.custom.incomingBonus = (api.custom.incomingBonus ?? 0) + p[5]
    },
    onAnyActionStart(api) {
      if (api.actor !== api.index || !['skill', 'ult'].includes(actionType(api.skill.slot))) return
      const before = api.custom.hpRatio ?? 1
      consumeHp(api, api.index, p[1])
      const paid = (before - (api.custom.hpRatio ?? 1)) * api.stats().hp
      api.addBuff({ key: 'lc:flame', stat: 'dmgBonus', value: p[2] + (paid > p[3] + 1e-8 ? p[4] : 0) })
    },
    onAction(api) {
      if (api.phase === 'after' && ['skill', 'ult'].includes(actionType(api.skill.slot)))
        api.removeBuff('lc:flame')
    },
  }),
}
attackRules[23044] = {
  skip: [1, 2],
  events: (p) => ({
    onBattleStart(api) {
      api.addBuff({ key: 'lc:dawn', stat: 'defIgnore', value: p[1] })
    },
    onAction(api) {
      if (api.phase === 'after' && api.skill.slot === 'ult')
        api.addBuff({ key: 'lc:sun', stat: 'dmgBonus', value: p[2] })
    },
    onTurnStart(api) {
      api.removeBuff('lc:sun')
    },
  }),
}
attackRules[23045] = {
  skip: [1, 2],
  events: (p) => ({
    onAction(api) {
      if (api.skill.slot !== 'ult') return
      const high = api.member.ultResource !== 'custom' && api.member.energyMax >= p[2]
      if (api.phase === 'before')
        api.addBuff({ key: 'lc:coronation', stat: 'atkPct', value: p[5] + (high ? p[1] : 0), duration: p[3] })
      else if (high) api.gainEnergy(api.member.energyMax * p[4])
    },
  }),
}
attackRules[23062] = {
  skip: [2, 3],
  events: (p) => {
    function court(api) {
      api.addBuff(
        { key: 'fate:king:crit', stat: 'critDmg', value: p[4], duration: p[3], tickOnCaster: true },
        'team',
      )
    }
    return {
      onBattleStart: court,
      onAction(api) {
        if (api.skill.slot !== 'ult') return
        if (api.phase === 'before') {
          court(api)
          api.addBuff({
            key: 'lc:king:damage',
            stat: 'dmgBonus_ult',
            value: Math.min(p[5], p[2] * spentEnergy(api)),
          })
        } else api.removeBuff('lc:king:damage')
      },
    }
  },
}
