// https://hsr.keqingmains.com/march-7th/
// https://www.prydwen.gg/star-rail/characters/jingliu/
// https://www.wywyx.com/gonglue/202403/467631.html
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, base, close } from '../test-support/battle.js'
import { countDebuffs, frozenAt } from '../vendor/engine2/equipment.js'
import { advance, castSkill, initialState, logToArray, startBattle } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

const options = { ignoreConditions: false, details: true }
const enemy = { maxHp: 1, reinforcements: { energy: 10 } }
const opening = { ...options, techniques: true }
function start(ctx, index) {
  const st = initialState(ctx)
  st.rng = randomState(654, index)
  return startBattle(st, ctx)
}
for (const [id, slot] of [
  [1001, 'ult'],
  [1104, 'skill'],
  [1312, 'ult'],
  [1209, 'skill'],
]) {
  test(id + ' freeze triggers just one Dream per inflicting ability and respects immunity', () => {
    for (const freeze of [0, 1]) {
      const { st, cast } = setup([id, 1308], { enemy: { statusRes: { freeze } }, options })
      cast(slot)
      assert.equal(frozenAt(st), !freeze)
      assert.equal(st.custom[1308].dreams, 6 - freeze)
    }
  })
  test(id + ' freeze cannot be inherited by a reinforcement', () => {
    const { st, cast } = setup([id], { options, enemy })
    cast(slot)
    assert.ok(st.enemy.defeats)
    assert.equal(frozenAt(st), false)
    assert.equal(countDebuffs(st), 0)
  })
}

test('March keeps freeze on surviving neighbours and ticks only their damage', () => {
  const { st, ctx, cast, logs } = setup([1001, 1002], {
    options,
    enemy: { ...enemy, maxHp: 1000, count: 3, spd: 250 },
    stats: [{}, { atk: 10000 }],
  })
  cast('ult')
  assert.deepEqual(
    [0, 1, 2].map((p) => frozenAt(st, p)),
    [true, true, true],
  )
  cast('basic', 1)
  assert.deepEqual(
    [0, 1, 2].map((p) => frozenAt(st, p)),
    [false, true, true],
  )
  advance(st, ctx)
  const tick = logs().find((x) => x.skillName === 'Заморозка')
  close(tick.damage, 2 * base * 0.6)
  assert.deepEqual(tick.hits[0].positions, [1, 2])
})
test('March technique selects exactly one random enemy in series', () => {
  const { ctx } = setup([1001], { enemy: { count: 3 }, options: opening })
  const seen = new Set()
  for (let index = 0; index < 32; index++) {
    const st = start(ctx, index)
    const frozen = [0, 1, 2].filter((p) => frozenAt(st, p))
    assert.equal(frozen.length, 1)
    seen.add(frozen[0])
  }
  assert.equal(seen.size, 3)
})
test('Jingliu technique retains Syzygy and 15 Energy against Freeze immunity', () => {
  const { st, ctx, logs } = setup([1212], { enemy: { spd: 200, statusRes: { freeze: 1 } }, options: opening })
  assert.equal(st.custom[1212].syzygy, 1)
  assert.equal(st.units[0].energy, 15)
  assert.equal(frozenAt(st), false)
  advance(st, ctx)
  assert.equal(logs().filter((x) => x.action === 'custom').length, 0)
})
test('Jingliu technique rolls per recipient and ticks 80% Max HP only on the frozen positions', () => {
  const { ctx } = setup([1212], {
    stats: [{ hp: 1000, effectHitRate: 0.25 }],
    enemy: { count: 3, spd: 200, effectRes: 0.2, statusRes: { freeze: 0.5 } },
    options: opening,
  })
  const outcomes = new Set()
  for (let index = 0; index < 48; index++) {
    const st = start(ctx, index)
    const checks = logToArray(st.log)
      .flatMap((e) => e.checks ?? [])
      .filter((c) => c.kind === 'jingliu:freeze')
    assert.equal(checks.length, 3)
    for (const c of checks) close(c.chance, 0.5)
    const positions = [0, 1, 2].filter((p) => checks[p].success)
    assert.deepEqual(
      [0, 1, 2].filter((p) => frozenAt(st, p)),
      positions,
    )
    outcomes.add(positions.join())
    advance(st, ctx)
    const damage = logToArray(st.log)
      .filter((x) => x.action === 'custom' && x.av === 50)
      .reduce((n, x) => n + x.damage, 0)
    close(damage, positions.length * 0.8 * base)
  }
  assert.equal(outcomes.size, 8)
})
test('Jingliu freeze expires separately on replacement and subsequent turns', () => {
  const { st, ctx, cast, logs } = setup([1212, 1002], {
    options: opening,
    stats: [{ hp: 1000 }, { atk: 10000 }],
    enemy: { ...enemy, maxHp: 2000, count: 3, spd: 200 },
  })
  st.enemy.sides[0].nextAv = 60
  cast('basic', 1)
  assert.deepEqual(
    [0, 1, 2].map((p) => frozenAt(st, p)),
    [false, true, true],
  )
  advance(st, ctx)
  assert.deepEqual(
    logs()
      .filter((x) => x.action === 'custom')
      .map((e) => [e.av, e.damage]),
    [
      [50, 360],
      [60, 360],
    ],
  )
})
test('Ruan Mei gives one Dream for new marks per attack, none for a repeat', () => {
  const { st, cast } = setup([1303, 1308, 1001], { enemy: { count: 3 }, options: { ignoreConditions: true } })
  cast('ult')
  cast('basic', 2)
  assert.equal(st.custom[1308].dreams, 6)
  cast('basic', 2)
  assert.equal(st.custom[1308].dreams, 6)
  cast('ult', 2)
  assert.equal(st.custom[1308].dreams, 7)
  cast('ult', 2)
  assert.equal(st.custom[1308].dreams, 7)
})
for (const field of ['rmMarked', 'rmSpent']) {
  test('Reinforcements do not inherit Ruan Mei ' + field, () => {
    const { st, cast } = setup([1303, 1002], { enemy: { ...enemy, count: 2 } })
    st.enemy[field] = true
    st.enemy.sides[0][field] = true
    cast('basic', 1)
    assert.ok(!st.enemy[field])
    assert.equal(st.enemy.sides[0][field], true)
  })
}
test('Wiseman’s Folly disappears with the marked enemy, including lethal Ultimate', () => {
  const { st, cast, logs } = setup([1305, 1002], { enemy })
  cast('ult')
  assert.equal(st.custom[1305].folly, 0)
  cast('basic', 1)
  assert.equal(logs().filter((e) => e.action === 'F').length, 0)
})
test('Wiseman’s Folly is only triggered by another ally hitting the marked target', () => {
  const { st, ctx, cast, logs } = setup([1305, 1002], { enemy: { count: 2 } })
  cast('ult')
  const a = ctx.members[1].skills.basic
  castSkill(st, ctx, 1, { ...a, hits: a.hits.map((h) => ({ ...h, position: 1 })) }, 'A')
  assert.equal(st.custom[1305].folly, 2)
  cast('basic', 1)
  assert.equal(st.custom[1305].folly, 1)
  assert.equal(logs().filter((e) => e.action === 'F').length, 1)
})
