import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, hookApi } from '../vendor/engine2/sim.js'
import { consumeHp, restore, character } from '../vendor/engine2/health.js'
import { summon, dismiss } from '../vendor/engine2/overrides/_memory.js'
const set = (cavern, planar) => ({
  relics: { set4: cavern ? String(cavern) : null, set2: planar ? String(planar) : null },
})
function fight(ids, gear, extra = {}) {
  const b = setup(ids, { gear, options: { ignoreConditions: false }, ...extra })
  return { ...b, unit: (i = 0) => hookApi(b.st, b.ctx, i) }
}

// Hit counts and weights cross-checked against Fribbels' character tables
// at 098033cd2f43, and KQM's Feixiao / Moze Quick Guides.
test('Duke builds seven stacks inside Feixiao Q, carries over to skill and resets on the next single FUA', () => {
  const { cast, stats, ctx, logs } = fight([1220], [set(115)])
  const at = (n) => 1000 + 0.06 * n * ctx.members[0].panel._base.atk
  const ult = cast('ult')
  assert.equal(ult.hits.length, 7)
  for (const [idx, h] of ult.hits.entries()) close(h.factors.base, at(idx + 1) * (idx === 6 ? 1.6 : 0.9))
  close(stats().atk, at(7))
  close(cast('skill').hits[0].factors.base, (at(7) + 0.48 * ctx.members[0].panel._base.atk) * 2)
  assert.equal(logs().at(-1).action, 'F')
  close(stats().atk, at(1) + 0.48 * ctx.members[0].panel._base.atk)
})
test('Duke uses 7 equal hits on Numby but gives the eighth hit 30% of enhanced damage', () => {
  const { cast, stats, ctx } = fight([1112], [set(115)])
  const at = (n) => 1000 + 0.06 * n * ctx.members[0].panel._base.atk
  const skill = cast('skill').hits[0]
  close(skill.factors.base, at(4) * 1.5)
  close(stats().atk, at(7))
  assert.equal(skill.factors.critWeights.length, 7)
  close(skill.factors.critWeights[0], at(1) / (7 * at(4)))
  cast('ult')
  const enhanced = cast('skill').hits[0]
  close(enhanced.factors.base, at(5.2) * 3)
  close(stats().atk, at(8))
  close(enhanced.factors.critWeights[7], (at(8) * 0.3) / at(5.2))
  close(cast('basic').hits[0].factors.base, at(1))
  close(stats().atk, at(1))
})
test('without Duke, Moze FUA still has six critical rolls with a 60% last hit', () => {
  const { cast, logs } = fight([1223, 1102], [])
  cast('ult')
  const follow = logs().find((e) => e.action === 'F')
  assert.deepEqual(follow.hits[0].factors.critWeights, [0.08, 0.08, 0.08, 0.08, 0.08, 0.6])
})
test('Elation gear cannot advance, ignore defense or grant full team buffs unconditionally on other paths', () => {
  const { stats, st } = fight([1102, 1105], [set(129, 329), set(133, 325)])
  close(stats().bag.defIgnore || 0, 0)
  close(stats().critDmg, 0.5)
  close(stats(1).critDmg, 0.5)
  close(stats().elation, 0)
  close(st.units[0].nextAv, 100)
})
test('Dreamlit Actor applies Elation to the chosen ally of a non-Elation buffer only on a skill', () => {
  const { stats, cast } = fight([1102, 1101], [null, set(133)])
  close(stats().elation, 0)
  cast('skill', 1)
  close(stats().elation, 0.16)
  close(stats(1).elation, 0)
  close(stats().critDmg, 0.5)
})

test('Longevous gives no starting CR, stacks twice from ally HP payments even without a character HP hook', () => {
  const { unit, stats } = fight([1102, 1101], [set(113)])
  close(stats().critRate, 0)
  consumeHp(unit(1), 0, 0.1)
  close(stats().critRate, 0.08)
  consumeHp(unit(), 0, 0.05)
  consumeHp(unit(), 0, 0.05)
  close(stats().critRate, 0.16)
})
test('One hit gives one Longevous charge even with a shield or simultaneous HP loss', () => {
  for (const hpLoss of [0, 0.25]) {
    const { st, ctx, stats } = fight([1102], [set(113)], {
      enemy: { spd: 150, incoming: { target: 'all', hpLoss, energy: 0 } },
    })
    advance(st, ctx)
    close(stats().critRate, 0.08)
  }
})
test('Champion ATK stacks only after attacks and caps at 5', () => {
  const { stats, ctx, cast } = fight([1102], [set(105)])
  const base = ctx.members[0].panel._base.atk
  close(stats().atk, 1000)
  close(cast('basic').hits[0].factors.base, 1000)
  close(stats().atk, 1000 + 0.05 * base)
  for (let i = 0; i < 8; i++) cast('basic')
  close(stats().atk, 1000 + 0.25 * base)
})
test('Guard checks actual HP at start of turn, never at entry', () => {
  for (const ratio of [0.49, 0.5, 0.51]) {
    const { st, ctx, unit } = fight([1102], [set(106)])
    close(unit().unit.energy, 0)
    consumeHp(unit(), 0, 1 - ratio)
    advance(st, ctx)
    close(unit().unit.energy, ratio > 0.5 ? 0 : 5)
    close(unit().custom.hpRatio, ratio + (ratio > 0.5 ? 0 : 0.08))
  }
})
test('Wastelander requires a current debuff and separately an Imprisonment tag', () => {
  const { stats, unit } = fight([1102], [set(112)])
  close(stats().critRate, 0)
  close(stats().critDmg, 0.5)
  unit().addDebuff({ key: 'ordinary', stat: 'slow', value: 0.1 })
  close(stats().critRate, 0.1)
  close(stats().critDmg, 0.5)
  unit().addDebuff({ key: 'break:prison', stat: 'slow', value: 0.1 })
  close(stats().critDmg, 0.7)
})
test('Celestial Differentiator checks 120% CD and expires exactly after the first damaging action', () => {
  for (const critDmg of [1.199, 1.2]) {
    const { stats, cast } = fight([1101], [set(null, 305)], { stats: [{ critDmg }] })
    const bonus = critDmg >= 1.2 ? 0.6 : 0
    close(stats().critRate, bonus)
    cast('skill')
    close(stats().critRate, bonus)
    cast('basic')
    close(stats().critRate, 0)
  }
})
test('Sigonia and its counterparts do not credit defeats on an immortal target', () => {
  for (const id of [313, 326]) {
    const { stats, cast } = fight([1102], [set(null, id)])
    close(stats().critDmg, 0.5)
    cast('basic')
    close(stats().critDmg, 0.5)
  }
})
test('Sacerdos applies on a single-target ability, up to twice, never to the team by default', () => {
  const { stats, cast } = fight([1102, 1202], [{}, set(121)], { policy: [{}, { buffTarget: '1102' }] })
  close(stats().critDmg, 0.5)
  cast('skill', 1)
  close(stats().critDmg, 0.68)
  cast('ult', 1)
  cast('skill', 1)
  close(stats().critDmg, 0.86)
  close(stats(1).critDmg, 0.5)
})
test('Sacerdos does not apply to team-wide buffs or offensive skills', () => {
  const { stats, cast } = fight([1102, 1303], [set(121), set(121)])
  cast('skill', 0)
  cast('skill', 1)
  close(stats().critDmg, 0.5)
  close(stats(1).critDmg, 0.5)
})
test('Messenger and Watchmaker need an ally targeted by the Ultimate', () => {
  for (const [id, key] of [
    [114, 'spdPct'],
    [118, 'breakEffect'],
  ]) {
    const { stats, cast } = fight([1102, 1202], [set(id), set(id)])
    const value = () => stats().bag[key] || 0
    const start = value()
    cast('ult')
    close(value(), start)
    cast('ult', 1)
    close(value(), start + (id === 114 ? 0.12 : 0.3))
  }
})
test('Goddess of Sun and Thunder grants no permanent starting buff and triggers through other healers too', () => {
  const { unit, stats } = fight([1105, 1102], [set(125)])
  close(stats(1).critDmg, 0.5)
  restore(unit(), character(unit()), 200)
  close(stats(1).critDmg, 0.5)
  restore(unit(), character(unit(1)), 200)
  close(stats(1).critDmg, 0.65)
})
test('Scholar applies its 25% to the next skill, even if an intervening basic was used', () => {
  const { cast } = fight([1102], [set(122)])
  const control = fight([1102], [set(122)])
  control.cast('ult')
  control.cast('basic')
  const plain = control.cast('skill').hits[0].factors.bonus
  cast('ult')
  const basic = cast('basic').hits[0].factors.bonus
  const first = cast('skill').hits[0].factors.bonus
  const second = cast('skill').hits[0].factors.bonus
  close(first - basic, 0.45)
  close(second, plain - 0.25)
})
test('Wavestrider needs two ally assists before the ultimate buff and consumes both', () => {
  const { cast, unit } = fight([1102, 1202], [set(126)], { policy: [{}, { buffTarget: '1102' }] })
  cast('skill', 1)
  cast('ult')
  assert.equal(unit().getBuff('waves:atk'), null)
  cast('skill', 1)
  cast('ult')
  close(unit().getBuff('waves:atk').value, 0.48)
  unit().removeBuff('waves:atk')
  cast('ult')
  assert.equal(unit().getBuff('waves:atk'), null)
})

test('Subspace ASC Center uses the release 18% BE for all allies, threshold 145 and no double stacking', () => {
  for (const [spd, n] of [
    [144.99, 0],
    [145, 0.18],
  ]) {
    const { stats } = fight([1102, 1101, 1202], [{}, set(null, 330), set(null, 330)], {
      stats: [{ breakEffect: 0 }, { spd }, { spd }],
    })
    close(stats().breakEffect, n)
  }
})
test('Arcadia INCREASES damage for missing allies as well as present sprites, never for a normal full team', () => {
  for (const [size, n] of [
    [1, 0.36],
    [2, 0.24],
    [3, 0.12],
    [4, 0],
  ]) {
    const { stats } = fight([1102, 1104, 1202, 1105].slice(0, size), [set(null, 321)])
    close(stats().elementDmg, n)
  }
  const { stats, unit } = fight([1102, 1104, 1202, 1105], [set(null, 321)])
  unit(1).custom.sprite = { kind: 'ica' }
  close(stats().elementDmg, 0.09)
})
test('Self-Enshrouded Recluse CD follows active shields, with no double bonus or off-target buff', () => {
  const { unit, stats } = fight([1102, 1101], [{}, set(128)])
  close(stats().critDmg, 0.5)
  unit().addBuff({ key: 'other', stat: 'shield', value: 1 })
  close(stats().critDmg, 0.5)
  unit(1).addBuff({ key: 'second', stat: 'shield', value: 1 }, 0)
  close(stats().critDmg, 0.65)
  close(stats(1).critDmg, 0.5)
  unit(1).removeBuff('second', 0)
  close(stats().critDmg, 0.5)
})
test('Diviner checks the wearer at 120/160 SPD, waits for an Elation skill to grant a single team buff', () => {
  for (const [spd, cr] of [
    [119, 0],
    [120, 0.1],
    [159.99, 0.1],
    [160, 0.18],
  ]) {
    const { stats, unit } = fight([1102, 1101], [set(130)], { stats: [{ spd }] })
    close(stats().critRate, cr)
    close(stats(1).elation, 0)
    for (let i = 0; i < 2; i++) unit().cast({ ...unit().skillOf('basic'), slot: 'elation' }, { code: 'X' })
    close(stats(1).elation, 0.1)
  }
})
test('High-energy orb uses only the amount above 200 with 32% cap, no bonus below the threshold', () => {
  const low = fight([1102], [set(null, 328)]),
    high = fight([1505], [set(null, 328)]),
    ref = fight([1505], [{}])
  close(low.stats().elementDmg, 0)
  close(high.stats().elementDmg - ref.stats().elementDmg, 0.32)
})
test('Tengoku counts only 3 or more SP on the same turn', () => {
  const { stats, unit, st, ctx } = fight([1102], [set(null, 324)])
  close(stats().critDmg, 0.5)
  advance(st, ctx)
  unit().gainSP(-2)
  close(stats().critDmg, 0.5)
  unit().gainSP(-1)
  close(stats().critDmg, 0.82)
})
test('Sprite in play gates the BanAn and Amphoreus speed effects', () => {
  const { stats, unit } = fight([1102, 1101], [set(null, 318), set(null, 323)])
  close(stats().critDmg, 0.5)
  close(stats().spd, 100)
  summon(unit(), 'mem', 0.5)
  close(stats().critDmg, 0.82)
  summon(unit(1), 'ica', 0.5)
  close(stats().spd, 100 + 115 * 0.08)
  dismiss(unit(1))
  dismiss(unit())
  close(stats().critDmg, 0.5)
  close(stats().spd, 100)
})
test('Deliverer requires a sprite at the end of the previous basic or skill and expires on the next', () => {
  const { stats, unit, cast } = fight([1102, 1105], [set(127)])
  close(stats(1).elementDmg, 0)
  unit().custom.sprite = { kind: 'mem' }
  cast('basic')
  close(stats(1).elementDmg, 0.15)
  unit().custom.sprite = null
  cast('basic')
  close(stats(1).elementDmg, 0)
})
