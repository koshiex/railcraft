import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { nextFeixiao, queueFeixiao, clearFeixiao, takeFeixiao } from '../vendor/engine2/feixiao-boss.js'
import { advance, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

const boss = {
  level: 80,
  name: 'Фэйсяо',
  spd: 100,
  attackId: 2005010,
  maxHp: 1e6,
  toughness: 30,
  weak: ['Physical'],
  res: { Physical: 0, Ice: 0 },
  protection: 'shell',
}
const baseAttack = 552.320784
function encounter(changes = {}, ids = [1105], stats = {}) {
  const { st, ctx, cast } = setup(ids, {
    cycles: 6,
    stats: ids.map(() => ({ spd: 10, hp: 300000, def: 1200, energyRegen: 0, ...stats })),
    enemy: {
      ...boss,
      mode: 'normal',
      count: 1,
      attacks: 'auto',
      defeatAll: true,
      allowBreak: true,
      ...changes,
    },
    options: { details: true },
  })
  function until(av, state = st) {
    state.pending = null
    for (const u of state.units) u.nextAv = av
    advance(state, ctx)
    return logToArray(state.log).filter((e) => e.enemyMove)
  }
  return { st, ctx, cast, until }
}

test('200501003 schedules two snapshots of boss speed and breaking the boss clears only the pending one', () => {
  const en = { spdCur: 160 }
  const st = { av: 100, enemy: en }
  const ctx = { enemyCount: 1 }
  const info = {}
  queueFeixiao(st, en, info)
  assert.deepEqual(info.feixiaoAt, [131.25, 162.5])
  en.spdCur = 120
  assert.equal(nextFeixiao(st, ctx), 131.25)
  assert.equal(takeFeixiao(st, ctx), undefined)
  st.av = 131.25
  assert.equal(takeFeixiao(st, ctx).p, 0)
  assert.equal(nextFeixiao(st, ctx), 162.5)
  clearFeixiao(en)
  assert.equal(nextFeixiao(st, ctx), Infinity)
})

test('story phase I has no beasts, two inserted attacks, then All and Single on a 125% gauge', () => {
  const f = encounter()
  const moves = f.until(226)
  assert.equal(f.ctx.allFoes.length, 1)
  assert.equal(f.st.enemy.sides.length, 0)
  assert.deepEqual(
    moves.map(({ av, enemyMove: m }) => [av, m.id, m.feixiao ?? false]),
    [
      [100, 200501002, false],
      [100, 200501003, false],
      [150, 200501003, true],
      [200, 200501003, true],
      [225, 200501006, false],
      [225, 200501001, false],
    ],
  )
  assert.deepEqual(moves[1].enemyMove.feixiaoAt, [150, 200])
  assert.equal(moves[1].incoming, undefined)
  const attacks = moves.filter((e) => e.incoming)
  for (const [j, e] of attacks.entries()) {
    const mult = [4, 3, 3, 3.6, 3.5][j]
    const hit = e.incoming[0]
    close(hit.damage.raw, baseAttack * mult)
    close(hit.damage.taken, (baseAttack * mult * 1000) / 2200)
    close(hit.regeneration.base, 10)
  }
  assert.equal(f.st.enemy.attackTurn, 2)
  assert.equal(f.st.enemy.turns, 2)
  assert.equal(f.st.units[0].energy, 50)
})

test('break clears both future inserts, just the pending one, or none without losing the second pair', () => {
  for (const [at, kept] of [
    [130, 0],
    [175, 1],
    [210, 2],
  ]) {
    const f = encounter()
    f.until(at)
    close(f.st.units[0].energy, 10 * (kept + 1))
    const attack = f.cast('basic')
    // Equal level DEF, 10% intact bar reduction, 60% armor and 20% Fatigue.
    close(attack.hits[0].dmg, 1000 * 0.5 * 0.9 * 0.4 * 0.8)
    assert.equal(f.st.enemy.broken, true)
    assert.equal(nextFeixiao(f.st, f.ctx), Infinity)
    close(f.st.enemy.nextAv, 325)
    // +50% vulnerability while broken, no armor and no intact-bar reduction.
    close(f.cast('basic').hits[0].dmg, 1000 * 0.5 * 1.5 * 0.8)
    const moves = f.until(326)
    assert.equal(moves.filter((e) => e.enemyMove.feixiao).length, kept)
    assert.deepEqual(
      moves.slice(-2).map((e) => [e.av, e.enemyMove.id]),
      [
        [325, 200501006],
        [325, 200501001],
      ],
    )
    assert.equal(f.st.enemy.broken, false)
  }
})

test('a branch which breaks the boss cannot remove an attack from a cloned search state', () => {
  const f = encounter()
  f.until(120)
  const clone = cloneState(f.st)
  f.cast('basic')
  assert.equal(f.until(201).filter((e) => e.enemyMove.feixiao).length, 0)
  const replay = f.until(201, clone)
  assert.deepEqual(
    replay.filter((e) => e.enemyMove.feixiao).map((e) => e.av),
    [150, 200],
  )
  assert.equal(clone.units[0].energy, 30)
})

test('killing the caster retires its pending actions, even when another enemy is promoted', () => {
  const side = { ...boss, attackId: 8012010, spd: 10, protection: undefined }
  const f = encounter({ count: 2, sides: [side], maxHp: 1 })
  f.until(120)
  f.cast('basic')
  assert.equal(f.until(260).filter((e) => e.enemyMove.feixiao).length, 0)
  assert.deepEqual(f.st.field.slots, [1])
})

test('separate Feixiao casts retain the correct clocks and identities after the first enemy dies', () => {
  const side = { ...boss, spd: 80 }
  const f = encounter({ count: 2, sides: [side], maxHp: 1 })
  f.until(160)
  f.cast('basic')
  const moves = f.until(255).filter((e) => e.enemyMove.feixiao)
  assert.deepEqual(
    moves.map((e) => [e.av, e.position]),
    [
      [150, 0],
      [187.5, 1],
      [250, 1],
    ],
  )
})

test('each extra attack independently resolves its target, counters and energy once regardless of its two hits', () => {
  const f = encounter({ toughness: 1200 }, [1107])
  const moves = f.until(205)
  assert.deepEqual(
    moves.filter((e) => e.enemyMove.feixiao).map((e) => e.enemyMove.hits),
    [2, 2],
  )
  const counters = logToArray(f.st.log).filter(
    (e) => e.charId === '1107' && e.hits?.some((h) => h.type === 'fua'),
  )
  assert.deepEqual(
    counters.map((e) => e.av),
    [100, 150, 200],
  )
})
test('seeded inserts use aggro and may choose a different target from the opening hit', () => {
  const f = encounter({ toughness: 1200 }, [1105, 1106])
  const draw = (seed) => {
    const st = cloneState(f.st)
    st.rng = randomState(seed, 0)
    return f
      .until(201, st)
      .filter((e) => e.incoming)
      .map((e) => e.incoming[0].charId)
  }
  assert.deepEqual(draw(11), draw(11))
  assert.ok([1, 2, 3, 4, 5, 6, 7, 8].some((seed) => new Set(draw(seed)).size === 2))
})

test('an insert triggers on the inclusive horizon but never after it or after the battle ends', () => {
  const f = encounter({ maxHp: 1 })
  f.until(105)
  castSkill(f.st, f.ctx, 0, f.ctx.members[0].skills.basic, 'A')
  assert.equal(f.until(210).filter((e) => e.enemyMove.feixiao).length, 0)
  const run = setup([1105], {
    cycles: 1,
    stats: [{ spd: 10, hp: 100000 }],
    enemy: { ...boss, attacks: 'auto', mode: 'normal', defeatAll: true },
  })
  advance(run.st, run.ctx)
  assert.deepEqual(
    logToArray(run.st.log)
      .filter((e) => e.enemyMove?.feixiao)
      .map((e) => e.av),
    [150],
  )
})

test('two SkillP01 hits award 10 base energy once per event, with energy regeneration', () => {
  const f = encounter({}, [1105], { energyRegen: 0.2 })
  const events = f.until(201).filter((e) => e.enemyMove.feixiao)
  assert.equal(events.length, 2)
  for (const e of events) close(e.incoming[0].regeneration.base, 10)
  close(f.st.units[0].energy, 36)
})
