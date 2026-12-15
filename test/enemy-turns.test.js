import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, buildResult, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

const foe = (attackId, opts) => ({
  name: 'Враг ' + attackId,
  attackId,
  level: 80,
  spd: 100,
  weak: [],
  res: {},
  toughness: 120,
  ...opts,
})
const archer = foe(3002020)
function scene(formation, ids = [1102], opts = {}) {
  const { cycles = 1, enemy, ...other } = opts
  const [main, ...sides] = formation
  const { st, ctx } = setup(ids, {
    cycles,
    ...other,
    enemy: {
      attacks: 'auto',
      ...main,
      count: formation.length,
      ...(sides.length ? { sides } : {}),
      ...enemy,
    },
    stats: ids.map((_, i) => ({ hp: 20000, def: 2000, spd: 10, energyRegen: 0, ...opts.stats?.[i] })),
  })
  function play(branch = st) {
    advance(branch, ctx)
    const events = logToArray(branch.log)
    const attacks = events.filter((e) => e.incoming)
    return { events, attacks, result: buildResult(branch, ctx, []) }
  }
  return { st, ctx, play }
}
test('individual AV and each source level, ATK and SPD are used, even when both names are the same', () => {
  const first = foe(3002020, { level: 95, attackGroup: 'hall' })
  const second = foe(3002020, { level: 1, spd: 200, initialAVRatio: 0.5 })
  const f = scene([first, second])
  const { attacks, result } = f.play()
  assert.deepEqual(
    attacks.map((e) => [e.av, e.position, e.enemyMove.id]),
    [
      [25, 1, 300202001],
      [75, 1, 300202001],
      [100, 0, 300202001],
      [125, 1, 300202001],
    ],
  )
  close(attacks[0].incoming[0].damage.raw, 11.52 * 3)
  close(attacks[0].incoming[0].damage.defense, 210 / 2210)
  close(attacks[2].incoming[0].damage.raw, 625.5117 * 3)
  close(attacks[2].incoming[0].damage.defense, 1150 / 3150)
  close(result.byMember[0].enemyEnergy.credited, 60)
  assert.equal(result.byMember[0].enemyEnergy.attacks, 4)
})
test('simultaneous enemies resolve separately, allowing a newly ready ultimate between actions', () => {
  const f = scene([archer, archer], [1102], { policy: [{ ultMode: 'asap' }] })
  f.st.units[0].energy = f.ctx.members[0].energyMax - 15
  const { events } = f.play()
  assert.deepEqual(
    events.filter((e) => e.incoming || e.action === 'Q').map((e) => [e.av, e.action, e.position]),
    [
      [100, 'enemy', 0],
      [100, 'Q', undefined],
      [100, 'enemy', 1],
    ],
  )
})
test('one turn for an identical linked side is not a duplicate attack from the focus', () => {
  const f = scene([archer, null], [1107])
  const { attacks, events } = f.play()
  assert.deepEqual(
    attacks.map((e) => e.position),
    [0, 1],
  )
  const counters = events.filter((e) => e.action === 'F')
  assert.equal(counters.length, 2)
  assert.equal(counters[1].hits[0].position, 1)
  assert.ok(f.st.enemy.markedByClara)
  assert.ok(f.st.enemy.sides[0].markedByClara)
})
test('preparations and control do not generate phantom receipts or consume the next skill', () => {
  const f = scene([foe(1012010), foe(8012010)], [1102, 1105], { cycles: 3 })
  f.st.enemy.sides[0].skipFrozenTurn = true
  const { events, attacks } = f.play()
  const actions = events.filter((e) => e.enemyMove)
  assert.deepEqual(
    actions.filter((e) => !e.position).map((e) => [e.av, e.enemyMove.id, !!e.incoming]),
    [
      [100, 101201001, true],
      [200, 101201002, false],
      [300, 101201001, true],
    ],
  )
  assert.deepEqual(
    attacks.filter((e) => e.position).map((e) => [e.av, e.enemyMove.id, e.incoming.length]),
    [
      [150, 801201001, 1],
      [250, 801201002, 2],
      [350, 801201001, 1],
    ],
  )
  assert.ok(events.some((e) => e.position === 1 && e.frozen && e.av === 100 && !e.incoming))
  assert.equal(attacks.find((e) => e.av === 250).incoming[1].regeneration.base, 5)
})
test('per-foe taunt and damage reduction belong to that attacker alone', () => {
  const f = scene([archer, archer], [1105, 1102])
  f.st.shared.localModifiers = true
  f.st.enemy.debuffs.push({ key: 'a', stat: 'taunt', value: 1, src: 0, order: 1, local: true })
  f.st.enemy.sides[0].debuffs.push(
    { key: 'b', stat: 'taunt', value: 1, src: 1, order: 2, local: true },
    { key: 'c', stat: 'weaken', value: 0.5, stacks: 1, local: true },
  )
  const { attacks } = f.play()
  assert.deepEqual(
    attacks.map((e) => e.targeting.focus),
    ['1105', '1102'],
  )
  assert.ok(attacks.every((e) => e.targeting.reason === 'taunt'))
  close(attacks[0].incoming[0].damage.taken, 2 * attacks[1].incoming[0].damage.taken)
})
test('auto, off, manual, permanently broken and unconfigured opponents stay distinct', () => {
  for (const enemy of [
    { attacks: 'off' },
    { alwaysBroken: true },
    { attackId: undefined },
    { attacks: undefined },
  ])
    assert.equal(scene([archer, null], [1102], { enemy }).play().attacks.length, 0)
  const { attacks } = scene([archer, null], [1102], {
    enemy: { incoming: { target: 'first', rawDamage: 0, energy: 7 } },
  }).play()
  assert.deepEqual(
    attacks.map((e) => e.incoming[0].energyAfter),
    [7],
  )
  assert.ok(!attacks[0].enemyMove)
})
test('identical seed and repeated beam branches have no shared schedule or gauge mutations', () => {
  const f = scene([foe(8012010), archer], [1105, 1102], { cycles: 3 })
  f.st.rng = randomState(755, 91)
  const one = cloneState(f.st)
  const two = cloneState(f.st)
  const a = f.play(one)
  assert.equal(a.attacks.length, 6)
  assert.deepEqual(f.play(two).events, a.events)
  assert.equal(f.st.units[0].energy, 0)
  assert.equal(f.st.enemy.turns, 0)
  assert.deepEqual(f.st.rng.streams, {})
})
test('Echo of War Cocolia attacks, aims, and strikes that same target on the next AV, then summons without energy', () => {
  const f = scene([foe(1005012)], [1105, 1102], { cycles: 2, stats: [{ effectRes: 1 }, { effectRes: 1 }] })
  const { events, attacks } = f.play()
  const acted = events.filter((e) => e.enemyMove)
  assert.deepEqual(
    acted.map((e) => [e.av, e.enemyMove.id, !!e.incoming]),
    [
      [100, 100501201, true],
      [100, 100501208, false],
      [200, 100501202, true],
      [200, 100501204, false],
    ],
  )
  assert.equal(acted[1].enemyMove.aim, attacks[1].targeting.focus)
  assert.equal(attacks[1].targeting.reason, 'locked')
  close(attacks[0].incoming[0].damage.raw, 552.320784 * 3.5)
  close(attacks[1].incoming[0].damage.raw, 552.320784 * 6.5)
  assert.deepEqual(
    attacks.map((e) => e.incoming[0].regeneration.base),
    [10, 15],
  )
  assert.ok(!attacks[1].incoming[0].effects[0].success)
})
test('a counter defeating an actor cancels its remaining moves while the other actor keeps its turn', () => {
  const f = scene([foe(1005012, { maxHp: 1 }), foe(8012010, { maxHp: 100000 })], [1107], {
    enemy: { defeatAll: true },
  })
  const { events, attacks } = f.play()
  assert.deepEqual(
    events.filter((e) => e.enemyMove).map((e) => [e.position, e.enemyMove.id]),
    [
      [0, 100501201],
      [1, 801201001],
    ],
  )
  assert.equal(events.filter((e) => e.defeat).length, 1)
  assert.equal(attacks[1].actor, 'Враг 8012010')
  assert.equal(f.st.enemy.attackTurn, 1)
})
test('a lethal opening DoT cancels the scheduled attack, with an independent survivor in the same AV', () => {
  const f = scene([foe(3002020, { maxHp: 1 }), foe(8012010, { maxHp: 100000 })], [1105], {
    enemy: { defeatAll: true },
  })
  f.st.enemy.dots = [
    {
      owner: 0,
      position: 0,
      remaining: 1,
      name: 'Тест',
      key: 'test',
      hit: { target: 'single', element: 'Physical', dmgType: 'dot', mult: 1, scaling: 'atk', _instant: true },
    },
  ]
  const { attacks, events } = f.play()
  assert.ok(events.some((e) => e.action === 'DoT' && e.damage > 1))
  assert.deepEqual(
    attacks.map((e) => [e.av, e.position, e.enemyMove.id]),
    [[100, 1, 801201001]],
  )
  assert.equal(f.st.units[0].custom.enemyEnergy.credited, 10)
})
test('a new wave enters with a fresh clock, while the recipient keeps the first hit and kill credit', () => {
  const second = foe(3002020, { maxHp: 100000, spd: 200 })
  const f = scene([foe(8012010, { maxHp: 1 })], [1107], {
    enemy: { defeatAll: true, nextWave: { mode: 'locked', foes: [second] } },
  })
  const { attacks, events } = f.play()
  assert.deepEqual(
    attacks.map((e) => [e.av, e.position, e.enemyMove.id]),
    [
      [100, 0, 801201001],
      [150, 1, 300202001],
      [200, 1, 300202001],
      [250, 1, 300202001],
    ],
  )
  assert.equal(events.filter((e) => e.action === 'wave').length, 1)
  close(attacks[1].incoming[0].energyBefore, 10 + 10 + 5)
})
test('a replacement starts its own attack pattern, while a break stops the second action', () => {
  const f = scene([foe(1005012, { maxHp: 1 })], [1107], {
    cycles: 2,
    enemy: { reinforcements: { energy: 5, goal: 3 } },
  })
  const { attacks, events } = f.play()
  assert.deepEqual(
    attacks.map((e) => e.enemyMove.id),
    [100501201, 100501201],
  )
  assert.equal(events.filter((e) => e.enemyMove).length, 2)
  const b = scene([foe(1005012, { weak: ['Physical'], toughness: 1 })], [1107], {
    enemy: { allowBreak: true },
  })
  const result = b.play()
  assert.equal(result.events.filter((e) => e.enemyMove).length, 1)
  assert.ok(b.st.enemy.broken)
  assert.ok(b.st.enemy.nextAv > 200)
})
