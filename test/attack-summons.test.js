import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { summonPlan } from '../shared/summons.js'
import { hpLost, enterTarget } from '../vendor/engine2/enemy-health.js'

const cocolia = {
  mode: 'normal',
  count: 1,
  level: 80,
  name: 'Коколия',
  spd: 100,
  attackId: 1005012,
  attacks: 'auto',
  maxHp: 1e6,
  toughness: 540,
  defeatAll: true,
}
function scene(cycles = 3, stats = [{}, {}], enemy = {}) {
  const { ctx, st, act } = setup([1102, 1105].slice(0, stats.length), {
    cycles,
    enemy: { ...cocolia, ...enemy },
    stats: stats.map((s) => ({ spd: 10, hp: 20000, def: 2000, effectRes: 1, energyRegen: 0, ...s })),
  })
  function play(state = st) {
    advance(state, ctx)
    const log = logToArray(state.log)
    return { log, attacks: log.filter((e) => e.incoming), result: buildResult(state, ctx, []) }
  }
  return { ctx, st, play, act }
}
test('weekly lances appear on the summon, follow independent clocks and each give ten energy per character hit', () => {
  const { play } = scene()
  const { log, attacks, result } = play()
  assert.deepEqual(
    log.filter((e) => e.arrivals).map((e) => [e.av, e.arrivals.map((x) => [x.position, x.hp, x.bar])]),
    [
      [
        200,
        [
          [1, 30971, 40],
          [2, 30971, 40],
        ],
      ],
    ],
  )
  const sides = attacks.filter((e) => e.position)
  assert.deepEqual(
    sides.map((e) => [e.av, e.position, e.enemyMove.id]),
    [
      [225, 1, 100201701],
      [266.67, 2, 100201801],
      [308.33, 1, 100201701],
      [350, 2, 100201801],
    ],
  )
  for (const action of sides) {
    assert.deepEqual(
      action.incoming.map((r) => r.regeneration.base),
      [10, 10],
    )
    close(action.incoming[0].damage.raw, 552.320784 * 2.5)
  }
  assert.deepEqual(
    result.byTarget.map((t) => t.minion?.spawnHP),
    [undefined, 30971, 30971],
  )
})
test('the next summon replaces surviving lances without counting victories or attaching old clocks', () => {
  const f = scene(6)
  const alt = cloneState(f.st)
  const { log, attacks, result } = f.play()
  const summons = log.filter((e) => e.arrivals)
  assert.equal(summons.length, 2)
  assert.deepEqual(summons[1].leaving, [1, 2])
  assert.equal(result.byTarget[1].minion.dismissedHP, 30971)
  assert.equal(result.byTarget[1].minion.spawnHP, 61942)
  assert.deepEqual(
    attacks.filter((e) => e.position && e.av > 500).map((e) => e.av),
    [525, 566.67, 608.33, 650],
  )
  assert.ok(!log.some((e) => e.defeat))
  assert.deepEqual(f.play(alt).result, result)
})
test('defeating the body before a lance acts cancels both minions and all future attack energy', () => {
  const f = scene(3, [{ spd: 48, atk: 16000 }], { maxHp: 500 })
  const { log, attacks } = f.play()
  assert.equal(log.filter((e) => e.arrivals).length, 1)
  assert.ok(f.st.pending)
  const { act } = f
  act()
  const end = f.play()
  assert.equal(end.attacks.length, attacks.length)
  assert.equal(end.result.byTarget[1].minion.dismissedHP, 30971)
  assert.equal(end.log.filter((e) => e.defeat).length, 1)
})
test('story lances act at zero and 80% of their gauge without the weekly shield', () => {
  const f = scene(4, [{ spd: 28, atk: 1500 }], { attackId: 1005010, weak: ['Quantum'], allowBreak: true })
  const { log, attacks } = f.play()
  assert.deepEqual(
    log.find((e) => e.arrivals)?.arrivals.map((x) => x.position),
    [1, 2],
  )
  assert.deepEqual(
    attacks.filter((e) => e.position).map((e) => [e.av, e.enemyMove.id]),
    [[300, 100201301]],
  )
  const before = f.st.enemy.toughness
  f.act()
  assert.ok(f.st.enemy.toughness < before)
  assert.equal(f.play().attacks.find((e) => e.position === 2).av, 366.67)
})
test('Gepard alternates the instant Cannoneer and two Gunners respecting the final open slot', () => {
  const f = scene(9, [{ hp: 400000 }], { attackId: 1004020 })
  const { log, attacks } = f.play()
  const arrivals = log.filter((e) => e.arrivals)
  assert.deepEqual(
    arrivals.map((e) => [e.av, e.arrivals.map((a) => a.position)]),
    [
      [200, [1]],
      [500, [5, 6]],
      [800, [2]],
    ],
  )
  const adds = attacks.filter((e) => e.position)
  assert.deepEqual([adds[0].av, adds[0].enemyMove.id], [200, 100203001])
  assert.ok(
    adds.some((e) => e.enemyMove.id === 100203003 && e.av === 300 && e.incoming[0].regeneration.base === 12),
  )
  assert.equal(adds.filter((e) => e.enemyMove.id === 100205001 && e.av < 600).length, 2)
  assert.ok(adds.some((e) => e.av === 800 && e.position === 2 && e.enemyMove.id === 100203001))
})
test('Phantylia replenishes lotus capacity, takes real skill points, and replaces the next summon by a delaying attack at capacity', () => {
  const f = scene(5, [{ hp: 400000 }], { attackId: 8015020 })
  const { log } = f.play()
  assert.deepEqual(
    log.filter((e) => e.arrivals).map((e) => [e.av, e.arrivals.length]),
    [[100, 2]],
  )
  assert.deepEqual(
    log
      .filter((e) => e.enemyMove && !e.position)
      .slice(0, 8)
      .map((e) => e.enemyMove.id),
    [801502004, 801502001, 801502002, 801502001, 801502003, 801502001, 801502001, 801502003],
  )
  const lotus = log.filter((e) => e.enemyMove?.id === 801220001)
  assert.deepEqual(
    lotus.slice(0, 2).map((e) => [e.av, e.enemyMove.spLost, e.sp]),
    [
      [134.72, 1, 4],
      [169.44, 1, 3],
    ],
  )
  assert.ok(lotus.every((e) => !e.incoming))
  assert.equal(f.st.sp, 0)
  assert.equal(lotus.at(-1).enemyMove.spLost, 0)
})
test('a damaged lotus heals itself on its next action and returns three points when destroyed', () => {
  const f = scene(5, [{ spd: 55, hp: 100000 }], { attackId: 8015020 })
  f.play()
  const shoot = (mult) =>
    castSkill(
      f.st,
      f.ctx,
      0,
      {
        ...f.ctx.members[0].skills.basic,
        hits: [{ dmgType: 'basic', element: 'Quantum', mult, scaling: 'atk', target: 'single', position: 1 }],
        toughness: {},
        spCost: 0,
        spGain: 0,
      },
      'basic',
      { noSP: true, noEnergy: true },
    )
  shoot(3)
  const hurt = hpLost(f.st.enemy.sides[0])
  assert.ok(hurt > 0)
  f.st.units[0].nextAv = 214
  f.st.pending = null
  const { log } = f.play()
  const healing = log.findLast((e) => e.enemyMove?.id === 801220001 && e.position === 1)
  close(healing.enemyMove.healing, hurt)
  close(hpLost(f.st.enemy.sides[0]), 0)
  f.st.sp = 1
  shoot(2000)
  const defeat = logToArray(f.st.log).find((e) => e.defeat)
  assert.equal(defeat?.defeat.lotusSP, 3)
  assert.equal(f.st.sp, 4)
})
test('no synthetic targets in a fixed formation, a training script, a locked bar or a disabled run', () => {
  assert.equal(summonPlan(cocolia)?.pool.length, 2)
  for (const change of [
    { defeatAll: false },
    { count: 2 },
    { attacks: 'off' },
    { attacks: undefined },
    { mode: 'locked' },
    { incoming: { target: 'first' } },
  ])
    assert.equal(summonPlan({ ...cocolia, ...change }), undefined)
})
test('lances protect only the boss bar while at least one is present', () => {
  const f = scene(3, [{ spd: 48 }], { weak: ['Quantum'], allowBreak: true })
  f.play()
  assert.equal(f.st.enemy.sides.length, 2)
  const before = f.st.enemy.toughness
  f.act()
  assert.equal(f.st.enemy.toughness, before)
})
test('healing a former occupant does not increase a replacement’s HP', () => {
  const enemy = { damage: 180, offset: 180, healed: 40 }
  enterTarget(enemy, { foes: [{ cfg: { maxHp: 120 } }] }, 0)
  close(hpLost(enemy), 0)
  enemy.damage += 30
  enemy.healed += 15
  close(hpLost(enemy), 15)
})
