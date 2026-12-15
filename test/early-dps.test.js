import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, setup, close } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'

// https://hsr.keqingmains.com/misc/4s-at-a-glance/
// https://www.prydwen.gg/star-rail/characters/dan-heng/
test('Dan Heng consumes Wind RES PEN on the next attack after receiving a targeted ability', () => {
  const { cast } = setup([1002, 1105])
  close(cast('basic').damage, base)
  cast('skill', 1)
  close(cast('basic').damage, base * 1.36)
  cast('skill', 1)
  close(cast('basic').damage, base)
})
test('Dan Heng critical skill slows the enemy, allows +120% ATK on ult and +40% DMG on basic', () => {
  const { st, cast } = setup([1002], { options: { critMode: 'always', ignoreConditions: false } })
  cast('skill')
  close(st.enemy.spdCur, 20 * 0.88)
  close(cast('ult').damage, base * 5.2 * 1.5)
  close(cast('basic').damage, base * 1.4 * 1.5)
})
// https://hsr.keqingmains.com/arlan/
test('Arlan loses HP before damage, cannot spend the last HP, never expends SP', () => {
  const { st, cast } = setup([1008], { stats: [{ hp: 5000 }], sp: 0 })
  close(cast('skill').damage, base * 2.4 * (1 + 0.15 * 0.72))
  close(st.custom[1008].hpRatio, 0.85)
  for (let i = 0; i < 7; i++) cast('skill')
  close(st.custom[1008].hpRatio, 1 / 5000)
  close(st.sp, 0)
  close(cast('ult').damage, base * 3.2 * (1 + 0.72 * (1 - 1 / 5000)))
})
test('Arlan E6 changes the multiplier of each adjacent hit to the primary value at low HP', () => {
  const { cast } = setup([1008], { gear: [{ eidolon: 6 }], enemy: { count: 3 } })
  for (let i = 0; i < 4; i++) cast('skill')
  const q = cast('ult')
  close(q.hits[0].factors.base, q.hits[1].factors.base)
  close(q.hits[0].factors.bonus, 1 + 0.2 + 0.6 * 0.792)
})
// https://hsr.keqingmains.com/yanqing/
test('Yanqing gains Soulsteel only through his skill, with a weighted 60% follow-up, no recursive procs', () => {
  const { st, cast, stats } = setup([1209])
  cast('basic')
  assert.equal(st.units[0].counts.F, undefined)
  cast('skill')
  close(stats().critRate, 0.2)
  close(stats().critDmg, 0.8)
  close(st.units[0].energy, 20 + 30 + 6)
  const f = logToArray(st.log).filter((e) => e.action === 'F')
  assert.equal(f.length, 1)
  close(f[0].damage, 0.6 * 0.5 * base)
  cast('ult')
  close(stats().critRate, 0.8)
  close(stats().critDmg, 1.3)
})
test('Yanqing loses Soulsteel on a damaging enemy hit only', () => {
  for (const hpLoss of [0, 0.01]) {
    const { st, ctx, cast, stats } = setup([1209], {
      enemy: { spd: 150, incoming: { target: 'first', hpLoss, energy: 0 } },
    })
    cast('skill')
    advance(st, ctx)
    close(stats().critRate, hpLoss ? 0 : 0.2)
  }
})
// https://hsr.keqingmains.com/misha/
test('Misha double counts his skill by design: one charge from Skill and one from SP. Ult resets', () => {
  const { cast, st } = setup([1312, 1102], { enemy: { weak: ['Ice'], allowBreak: true, toughness: 600 } })
  cast('skill')
  close(st.units[0].energy, 32)
  cast('skill', 1)
  close(st.units[0].energy, 34)
  const before = st.enemy.toughness
  const e = cast('ult')
  close(e.damage, 6 * 0.6 * base)
  close(before - st.enemy.toughness, 30 + 5 * 15)
  close(cast('ult').damage, 3 * 0.6 * base)
})
test('Misha counts actual SP used and caps at 10 hits even after bursts of SP', () => {
  const { cast, ctx, st } = setup([1312, 1102], { options: { techniques: true } })
  const spender = hookApi(st, ctx, 1)
  spender.gainSP(-12)
  close(st.units[0].energy, 10)
  spender.gainSP(5)
  spender.gainSP(-5)
  close(st.units[0].energy, 20)
  close(cast('ult').damage, 10 * 0.6 * base)
})
