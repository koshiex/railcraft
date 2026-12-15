import test from 'node:test'
import assert from 'node:assert/strict'
import { base, close, setup } from '../test-support/battle.js'
import { randomState } from '../vendor/engine2/random.js'
import { initialState, startBattle } from '../vendor/engine2/sim.js'

// https://www.prydwen.gg/star-rail/characters/seele
// https://starrail.guru/character/zele-v-4-2/
test('Novaflare Seele uses a free skill after crossing 50%, including on her own attack', () => {
  const { cast, st, logs } = setup([1102], { enemy: { maxHp: 900 }, sp: 2 })
  close(cast('basic').damage, base)
  assert.equal(logs().length, 2)
  const free = logs()[1]
  assert.equal(free.action, 'E*')
  close(free.damage, 3.6 * base)
  close(st.units[0].energy, 20)
  assert.equal(st.sp, 3)
  cast('basic')
  assert.equal(logs().length, 3)
  const above = setup([1102], { enemy: { maxHp: 901 } })
  above.cast('basic')
  assert.equal(above.logs().length, 1)
  const dummy = setup([1102])
  dummy.cast('skill')
  assert.equal(dummy.logs().length, 1)
})
test('a free skill after an ally’s attack refreshes on Seele’s next natural turn, not another ally hit', () => {
  const { cast, st, logs, act } = setup([1102, 1105], {
    enemy: { maxHp: 900 },
    stats: [{ spd: 135 }, { spd: 90 }],
    sp: 0,
    policy: [{ mode: 'basicOnly' }],
  })
  cast('basic', 1)
  assert.equal(logs().at(-1).action, 'E*')
  assert.equal(st.units[0].energy, 0)
  assert.equal(st.sp, 1)
  cast('basic', 1)
  assert.equal(logs().filter((e) => e.action === 'E*').length, 1)
  act('A')
  assert.equal(logs().filter((e) => e.action === 'E*').length, 2)
  assert.equal(st.units[0].turns, 1)
})
test('Seele E1 checks HP between hit splits, including 80% exactly, without changing her panel', () => {
  const { cast, ctx } = setup([1102], {
    gear: [{ eidolon: 1 }],
    enemy: { maxHp: 1620 },
    options: { critMode: 'expected' },
  })
  const skill = cast('skill')
  assert.deepEqual(
    skill.hits.map((h) => h.factors.chance),
    [0, 0.15, 0.15, 0.15],
  )
  close(skill.damage, base * 3.6 * 0.2 + (1000 * 3.6 * 0.8 * (1 + 0.15 * 0.5) * 0.9) / 1.8)
  close(ctx.members[0].panel.critRate, 0)
})
test('Seele E6 uses the realized Ultimate crit for Butterfly Flurry, not its expected damage', () => {
  const results = new Set()
  for (let i = 0; i < 12; i++) {
    const { cast, st } = setup([1102, 1105], {
      gear: [{ eidolon: 6 }],
      stats: [{ critRate: 0.5 }],
      options: { critMode: 'expected' },
    })
    st.rng = randomState(98, i)
    const ult = cast('ult')
    cast('basic', 1)
    results.add(ult.damage)
    close(st.byType.true, 0.3 * ult.damage)
  }
  assert.equal(results.size, 2)
})
test('the technique is still a guaranteed crit with random critical hits disabled', () => {
  const { ctx } = setup([1102], { options: { techniques: true, critMode: 'never' } })
  const st = startBattle(initialState(ctx), ctx)
  close(st.dmg, base * 3.6 * 1.8 * 1.25 * 1.5)
})

const endless = { maxHp: 500, reinforcements: { energy: 10 } }
// https://www.prydwen.gg/star-rail/characters/seele/ (Novaflare)
// A kill by the automatic Skill qualifies. Resurgence consumes neither the
// natural turn nor remaining buff turns, and cannot grant itself again.
test('automatic Skill on an ally turn queues Resurgence without moving the original turn', () => {
  const b = setup([1102, 1105], {
    enemy: endless,
    policy: [{ mode: 'basicOnly' }],
    stats: [{ spd: 100 }, { spd: 90 }],
    sp: 1,
  })
  const u = b.st.units[0]
  b.cast('basic', 1)
  assert.equal(b.logs().find((e) => e.action === 'defeat')?.charId, '1102')
  assert.equal(u.energy, 10)
  const scheduled = u.nextAv
  b.act('A')
  assert.equal(b.st.av, 0)
  assert.equal(u.turns, 0)
  assert.ok(u.nextAv > 0 && u.nextAv < scheduled)
  assert.equal(b.logs().filter((e) => e.resurgence).length, 1)
  assert.equal(b.logs().filter((e) => e.action === 'defeat').length, 2)
  assert.equal(u.buffs.find((x) => x.key === 'seele:amp').remaining, 3)
  assert.equal(u.buffs.find((x) => x.key === 'seele:nightshade').stacks, 2)
  b.act('A')
  assert.ok(b.st.av > 0)
  assert.equal(u.turns, 1)
})
test('one normal kill and one redirected automatic skill can grant two separate Resurgences, not four', () => {
  const b = setup([1102], {
    enemy: { ...endless, maxHp: 100 },
    gear: [{ eidolon: 4 }],
    policy: [{ mode: 'basicOnly', ultMode: 'asap' }],
    start: 0.15,
  })
  const u = b.st.units[0]
  b.act('A')
  assert.equal(u.turns, 1)
  assert.equal(b.logs().filter((e) => e.action === 'defeat').length, 2)
  close(u.energy, 0.15 * b.ctx.members[0].energyMax + 20 + 2 * (10 + 15))
  b.act('A')
  b.act('A')
  assert.equal(b.logs().filter((e) => e.resurgence).length, 2)
  assert.equal(u.turns, 1)
  assert.equal(
    b.logs().some((e) => e.action === 'Q'),
    false,
  )
  assert.equal(u.buffs.find((x) => x.key === 'seele:nightshade').stacks, 3)
  assert.equal(u.buffs.find((x) => x.key === 'seele:amp').remaining, 3)
  assert.equal(
    u.buffs.some((x) => x.key === 'seele:e1:def'),
    false,
  )
})
test('a fresh target loses the previous E1 threshold even when a teammate triggered the defeat', () => {
  const b = setup([1102, 1105], { enemy: endless, gear: [{ eidolon: 1 }] })
  b.st.custom[1102].freeSkillUsed = true
  b.cast('basic', 1)
  assert.ok(b.st.units[0].buffs.some((x) => x.key === 'seele:e1:def'))
  b.cast('basic', 1)
  assert.ok(!b.st.units[0].buffs.some((x) => x.key === 'seele:e1:def'))
  b.act('E')
  assert.equal(b.st.units[0].turns, 1)
})
