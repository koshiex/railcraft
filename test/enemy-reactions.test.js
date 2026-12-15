import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, buildResult, logToArray } from '../vendor/engine2/sim.js'

const hero = (spd = 10) => ({ hp: 40000, spd, def: 3000, effectRes: 1, energyRegen: 0 })
const foe = (attackId, spd = 100, extra = {}) => ({
  name: '№' + attackId,
  spd,
  attackId,
  level: 80,
  toughness: 100,
  maxHp: 100000,
  weak: [],
  res: {},
  ...extra,
})
function fight(lineup, cycles = 1, stats = [hero(), hero()], enemy = {}) {
  const [main, ...sides] = lineup
  const f = setup((enemy.reinforcements ? [1105] : [1102, 1105]).slice(0, stats.length), {
    cycles,
    stats,
    policy: [{ mode: 'basicOnly' }],
    enemy: { mode: 'normal', attacks: 'auto', count: lineup.length, ...main, sides, ...enemy },
  })
  function play() {
    advance(f.st, f.ctx)
    const events = logToArray(f.st.log)
    const hits = events.filter((e) => e.incoming)
    return { events, hits, moves: events.filter((e) => e.enemyMove), result: buildResult(f.st, f.ctx, []) }
  }
  return { ...f, play }
}
const gunner = foe(1002030, 60)
test('cover duplicates the focus with a separate 12-energy blast without spending the gunner turn', () => {
  const f = fight([foe(3002020), gunner], 2)
  const { hits } = f.play()
  assert.deepEqual(
    hits.map((e) => [e.av, e.position, e.enemyMove.id]),
    [
      [100, 0, 300202001],
      [100, 1, 100203003],
      [166.67, 1, 100203001],
      [200, 0, 300202001],
      [200, 1, 100203003],
    ],
  )
  assert.equal(hits[1].targeting.focus, hits[0].targeting.focus)
  assert.deepEqual(
    hits[1].incoming.map((x) => x.regeneration.base),
    [12, 12],
  )
  close(hits[1].incoming[0].damage.raw, 552.320784 * 2.2)
  close(hits[1].incoming[1].damage.raw, 552.320784 * 1.5)
  assert.equal(f.st.enemy.sides[0].turns, 1)
})
test('multi-step turns trigger cover once, with no activation while broken or when there is no supporting ally', () => {
  const f = fight([foe(3003010), gunner])
  assert.deepEqual(
    f.play().hits.map((e) => e.enemyMove.id),
    [300301001, 100203003, 300301002],
  )
  const b = fight([foe(3003010), gunner])
  b.st.enemy.sides[0].broken = true
  assert.deepEqual(
    b.play().hits.map((e) => e.enemyMove.id),
    [300301001, 300301002],
  )
  const solo = fight([foe(1002030)], 2)
  assert.deepEqual(
    solo.play().hits.map((e) => e.enemyMove.id),
    [100203001, 100203001],
  )
})
test('a defeated ally no longer receives cover and the replacement in that slot is a different monster', () => {
  const f = fight([foe(3002020, 100, { maxHp: 5 }), gunner], 2, [hero(105)], {
    reinforcements: { energy: 5, goal: 4 },
  })
  f.act('A')
  assert.equal(f.st.enemy.defeats, 1)
  f.st.units[0].nextAv = 900
  const { hits } = f.play()
  assert.deepEqual(
    hits.map((e) => e.enemyMove.id),
    [100203001, 300202001],
  )
})
test('a Lieutenant counters the character who hit the stance immediately and resets its normal turn interval', () => {
  const f = fight([foe(1003010)], 3, [hero(45), hero()])
  f.play()
  assert.equal(f.st.pending.unit, 0)
  f.act()
  f.st.units[0].nextAv = 900
  const { hits } = f.play()
  assert.deepEqual(
    hits.map((e) => [e.av, e.enemyMove.id]),
    [
      [100, 100301001],
      [222.22, 100301002],
      [322.22, 100301001],
    ],
  )
  assert.equal(hits[1].targeting.focus, '1102')
  assert.equal(hits[1].incoming[0].regeneration.base, 20)
})
test('a weakness break clears the stance before the lieutenant can retaliate', () => {
  const f = fight([foe(1003010, 100, { weak: ['Quantum'], toughness: 1 })], 4, [hero(45)], {
    allowBreak: true,
  })
  f.play()
  f.act()
  assert.ok(f.st.enemy.broken)
  f.st.units[0].nextAv = 900
  const { hits } = f.play()
  assert.deepEqual(
    hits.map((e) => e.enemyMove.id),
    [100301001, 100301001],
  )
})
test('the lone lieutenant summons pairs of soldiers up to four plus the commander, with individual clocks and no duplicate slots', () => {
  const f = fight([foe(1003010)], 9, undefined, { defeatAll: true })
  const { hits, events, result } = f.play()
  assert.deepEqual(
    events.filter((e) => e.arrivals?.length).map((e) => e.arrivals.map((x) => x.position)),
    [
      [1, 2],
      [3, 4],
    ],
  )
  assert.equal(result.byTarget.length, 5)
  assert.deepEqual(
    hits.filter((e) => e.position && e.av < 301).map((e) => e.enemyMove.id),
    [100204001, 100204001],
  )
  assert.equal(hits.find((e) => e.position).av, 300.4)
})
