import assert from 'node:assert/strict'
import test from 'node:test'
import { setup } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { chooseTargets } from '../vendor/engine2/aggro.js'
import { randomState } from '../vendor/engine2/random.js'

const setupDuo = (ids, o = {}) =>
  setup(ids, {
    cycles: 1,
    enemy: { attackId: 3002020, attacks: 'auto', count: 2, spd: 100, ...o.enemy },
    options: { ignoreConditions: false, details: true },
    stats: ids.map(() => ({ spd: 10, hp: 20000, energyRegen: 0 })),
    ...o.cfg,
  })
const focus = (f, p = 0, hit) =>
  chooseTargets(f.st, f.ctx, { target: 'aggro', position: p, ...hit }).targeting

test('each monster checks Effect RES against the Preservation taunt and consumes it on its own clock', () => {
  const f = setupDuo([1104, 8003], {
    enemy: {
      effectRes: 0,
      controlRes: 1,
      sides: [
        {
          name: 'Страж',
          spd: 120,
          level: 80,
          attackId: 3002020,
          effectRes: 1,
          toughness: 80,
          weak: [],
          res: {},
        },
      ],
    },
  })
  f.st.rng = randomState(18, 3)
  f.cast('skill', 1)
  assert.equal(focus(f).reason, 'taunt')
  assert.equal(focus(f, 1).reason, 'draw')
  const marks = f
    .logs()
    .at(-1)
    .checks.filter((x) => x.kind.includes('Провокация'))
  assert.deepEqual(
    marks.map((x) => [x.chance, x.success]),
    [
      [1, true],
      [0, false],
    ],
  )
  advance(f.st, f.ctx)
  assert.equal(focus(f).reason, 'draw')
})
test('a standoff controls only the duelling monster and the adjacent one still uses aggro', () => {
  const f = setupDuo([1104, 1315])
  f.cast('skill', 1)
  assert.equal(focus(f).reason, 'taunt')
  assert.equal(focus(f, 1).reason, 'weighted')
})
test('a fresh taunt can divert a lock. A solo territory takes priority over both', () => {
  const f = setupDuo([1104, 8003, 1408])
  f.cast('skill', 1)
  const hit = { locked: 0 }
  assert.equal(focus(f, 0, hit).focus, '8003')
  assert.equal(focus(f, 0, hit).reason, 'taunt')
  f.st.shared.territory = 2
  assert.equal(focus(f, 0, hit).focus, '1408')
})
test('the next enemy has a new before-turn window even at the same AV as a previous insertion', () => {
  const f = setupDuo([1105, 1102], {
    cfg: { policy: [{ ultMode: 'beforeEnemy' }, { ultMode: 'beforeEnemy' }] },
  })
  f.st.units[0].energy = f.ctx.members[0].energyMax - 15
  f.st.units[1].energy = f.ctx.members[1].energyMax
  advance(f.st, f.ctx)
  const events = logToArray(f.st.log).filter((e) => e.action === 'Q' || e.incoming)
  assert.deepEqual(
    events.map((e) => [e.av, e.charId]),
    [
      [100, '1102'],
      [100, null],
      [100, '1105'],
      [100, null],
    ],
  )
})
test('a weakness break during lock cancels Cocolia’s prepared attack and restarts aim', () => {
  const f = setup([1102], {
    cycles: 4,
    enemy: {
      attackId: 1005012,
      attacks: 'auto',
      spd: 100,
      toughness: 1,
      allowBreak: true,
      weak: ['Quantum'],
    },
    stats: [{ spd: 80, hp: 20000 }],
  })
  f.act()
  assert.ok(f.st.enemy.broken)
  assert.equal(f.st.enemy.aim, undefined)
  f.st.units[0].nextAv = 1000
  advance(f.st, f.ctx)
  const moves = logToArray(f.st.log).filter((x) => x.enemyMove)
  assert.deepEqual(
    moves.slice(0, 4).map((x) => x.enemyMove.id),
    [100501201, 100501208, 100501201, 100501208],
  )
  assert.ok(moves[2].recovered)
})
