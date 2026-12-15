import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, base, close } from '../test-support/battle.js'

// https://hsr.keqingmains.com/asta/
test('Asta skill: 5 x 50%, 30 Energy, 10 + 4 x 5 toughness and two charges vs Fire', () => {
  const { ctx, st, cast, stats } = setup([1009, 1102], {
    enemy: { weak: ['Fire'], allowBreak: true, toughness: 300 },
  })
  const e = cast('skill')
  close(e.damage, base * 0.5 * 5 * 1.18)
  close(e.energy, 30)
  close(st.enemy.toughness, 210)
  close(stats(1).atk, 1000 + 0.28 * ctx.members[1].panel._base.atk)
})
test('Asta E1 adds one hit and 6 energy. Speed buff rescales unfinished bars', () => {
  const { cast, st, stats } = setup([1009, 1102], { gear: [{ eidolon: 1 }] })
  close(cast('skill').energy, 36)
  cast('ult')
  close(stats(1).spd, 150)
  close(st.units[1].nextAv, 10000 / 150)
})
test('Asta uses the expected number of distinct targets, decaying from her second turn', () => {
  const { ctx, st, act, stats } = setup([1009, 1102], {
    stats: [{ spd: 150 }, { spd: 1 }],
    enemy: { count: 2 },
  })
  act()
  // The second target is missed by all four extra bounces with P = 1/16.
  close(stats(1).atk, 1000 + (1 + 15 / 16) * 0.14 * ctx.members[1].panel._base.atk)
  act()
  close(st.units[0].turns, 2)
  close(stats(1).atk, 1000 + (1 + 15 / 16) * 0.14 * ctx.members[1].panel._base.atk)
})
test('Asta Basic applies the optional 50% Burn for three turns', () => {
  const { st, cast } = setup([1009], { options: { ignoreConditions: false } })
  cast('basic')
  assert.equal(st.enemy.dots[0].remaining, 3)
  close(st.enemy.dots[0].hit.mult, 0.5)
})
// https://hsr.keqingmains.com/hanya/
// https://mrpokke.com/hanya-unit-analysis/
test('Burden counts its applying Skill. Two SP refunds total and two energy each. Burden is not a debuff.', () => {
  const { cast, st, stats } = setup([1215, 1102], { sp: 3 })
  cast('skill')
  assert.equal(st.sp, 2)
  assert.equal(st.enemy.debuffs.length, 0)
  close(cast('skill', 1).damage, base * 3.6 * 1.3)
  assert.equal(st.sp, 2)
  close(st.units[0].energy, 32)
  assert.ok(stats(1).atk > 1000)
  cast('skill', 1)
  cast('skill', 1)
  assert.equal(st.sp, 1)
  close(st.units[0].energy, 34)
  cast('basic', 1)
  cast('basic', 1)
  assert.equal(st.sp, 3)
})
test('Hanya E2 affects her ultimate snapshot, E4 increases duration', () => {
  const { cast, stats, st } = setup([1215, 1102], { gear: [{ eidolon: 4 }] })
  cast('skill')
  const spd = stats().spd
  assert.ok(spd > 100)
  cast('ult')
  close(stats(1).spd, 100 + spd * 0.2)
  assert.equal(st.units[1].buffs.find((b) => b.stat === 'spd').remaining, 3)
})
// https://hsr.keqingmains.com/yukong/
test('Bowstrings skip the activation turn, buff an inserted ultimate and the next two actual turns', () => {
  const { act, cast, stats, st, ctx } = setup([1207, 1102, 1009], {
    policy: [{ mode: 'skillFirst' }, { mode: 'basicOnly' }, { mode: 'basicOnly' }],
  })
  act()
  close(stats(1).atk, 1000 + ctx.members[1].panel._base.atk * 0.8)
  cast('ult')
  close(stats(1).critRate, 0.28)
  close(stats(1).critDmg, 1.15)
  act()
  close(stats(1).critRate, 0.28)
  act()
  close(stats(1).critRate, 0)
  close(st.units[0].energy, 11) // 5 + 2 each for Q, A, A
})
test('Yukong basic Talent doubles toughness every other turn, no duplicate attack or SP', () => {
  const { act, st } = setup([1207], {
    policy: [{ mode: 'basicOnly' }],
    enemy: { weak: ['Imaginary'], toughness: 300, allowBreak: true },
    sp: 1,
  })
  close(act().damage, base * 1.8 * 1.12)
  close(act().damage, base * 1.12)
  close(act().damage, base * 1.8 * 1.12)
  close(st.enemy.toughness, 150)
  assert.equal(st.sp, 4)
})
test('Yukong E6 inserts one stack before the Ultimate itself', () => {
  const { cast, stats } = setup([1207], { gear: [{ eidolon: 6 }] })
  cast('ult')
  assert.ok(stats().critRate > 0.28)
  assert.ok(stats().atk > 1000)
})
