import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, setup, close } from '../test-support/battle.js'

for (const id of [8001, 8002]) {
  // https://www.prydwen.gg/star-rail/characters/trailblazer-destruction/
  test(id + ' chooses only one Ultimate variant, A6 increases the main blast target only', () => {
    const solo = setup([id])
    close(solo.st.units[0].energy, 15)
    close(solo.cast('ult').damage, base * 4.5)
    const multi = setup([id], { enemy: { count: 3 } })
    close(multi.cast('ult').damage, base * (2.7 * 1.25 + 1.62 * 2))
    close(multi.cast('skill').damage, base * 1.25 * (1.25 + 2))
  })
  test(id + ' Physical break grants one +20% ATK and +10% DEF charge after damage', () => {
    const { stats, cast, ctx } = setup([id], {
      enemy: { weak: ['Physical'], allowBreak: true, toughness: 30 },
    })
    const before = stats()
    const e = cast('basic')
    close(e.hits[0].dmg, base)
    close(stats().atk, before.atk + ctx.members[0].panel._base.atk * 0.2)
    close(stats().def, before.def + ctx.members[0].panel._base.def * 0.1)
  })
}
for (const id of [8003, 8004]) {
  // https://hsr.keqingmains.com/fire-trailblazer/
  test(id + ' free enhanced Basic after Ult preserves 4 Magma Will, skill and hits charge the stock', () => {
    const { st, cast, act } = setup([id], {
      policy: [{ mode: 'basicOnly' }],
      gear: [{ eidolon: 4 }],
      sp: 1,
      stats: [{ def: 2000 }],
    })
    close(cast('ult').damage, 0.45 * (1000 + 2000 * 1.5))
    assert.equal(act().action, 'A+')
    assert.equal(act().action, 'A+')
    assert.equal(act().action, 'A')
    assert.equal(st.sp, 4)
  })
  test(id + ' Technique shields the wearer, A6 gives ATK during the turn and 5 energy', () => {
    const { st, act, ctx, stats } = setup([id], {
      policy: [{ mode: 'basicOnly' }],
      options: { techniques: true },
    })
    close(act().damage, (1000 + 0.15 * ctx.members[0].panel._base.atk) * 0.45)
    close(st.units[0].energy, 25)
    close(stats().atk, 1000)
  })
  test(id + ' a shield hit gives a stack even when HP loss is zero', () => {
    const { st, act } = setup([id], {
      policy: [{ mode: 'basicOnly' }],
      enemy: { spd: 130, incoming: { target: 'first', hpLoss: 0, energy: 0 } },
    })
    act()
    act()
    assert.equal(act().action, 'A+')
    assert.equal(st.custom[id].magma, 1)
  })
}
