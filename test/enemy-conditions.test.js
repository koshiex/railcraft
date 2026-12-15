import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, hookApi } from '../vendor/engine2/sim.js'
import { inflict } from '../vendor/engine2/enemy-effects.js'
import { randomState } from '../vendor/engine2/random.js'
const base = 552.320784
function fight(attackId, cycles = 3, res = 0, ids = [1105]) {
  const f = setup(ids, {
    cycles,
    enemy: { attackId, attacks: 'auto', spd: 100, level: 80 },
    stats: ids.map(() => ({ hp: 40000, spd: 10, def: 1000, effectRes: res, energyRegen: 0 })),
  })
  const go = () => {
    advance(f.st, f.ctx)
    const all = logToArray(f.st.log)
    return {
      all,
      moves: all.filter((e) => e.enemyMove),
      ticks: all.filter((e) => e.affliction).map((e) => e.affliction),
    }
  }
  return { ...f, go }
}

test('Kafka detonates a previous Shock without consuming it or paying a second batch of hit energy', () => {
  const f = fight(2004010, 3)
  const { all, ticks } = f.go()
  // The accelerated solo turn consumes one tick. The subsequent
  // detonation does not remove another stack before Shock is refreshed.
  assert.deepEqual(
    ticks.map((t) => [t.kind, t.trigger, t.left]),
    [['shock', undefined, 2], ['shock', 1, 2], ...Array(3).fill(['shock', 1, 3])],
  )
  for (const t of ticks) close(t.incoming[0].damage.raw, base * 0.75)
  assert.equal(
    all.findIndex((e) => e.affliction?.trigger) > all.findIndex((e) => e.enemyMove?.id === 200401002),
    true,
  )
  assert.equal(f.st.custom[1105].threats.shock.left, 3)
  assert.equal(f.st.units[0].custom.enemyEnergy.attacks, 5)
})
test('Kafka does not spread Shock from a resisted or cleansed centre to its neighbours', () => {
  const f = fight(2004010, 1, 0, [1105, 1106])
  f.st.enemy.attackTurn = 1
  const { moves, ticks } = f.go()
  assert.ok(!moves[0].incoming.some((x) => x.effects?.length))
  assert.equal(ticks.length, 0)
})
test('Gepard prefers a marked hero while the sign lasts', () => {
  const f = fight(1004020, 4, 0, [1105, 1106])
  const { moves } = f.go()
  const mark = moves.find((e) => e.enemyMove.id === 100402005).enemyMove.afflicted?.[0]
  assert.equal(mark?.effects[0].kind, 'gepardSign')
  for (const pair of moves.slice(-2)) assert.equal(pair.incoming[0].charId, mark.charId)
})
test('the Present applies a random DOT, then both, and detonates 125% without direct hit energy or counters', () => {
  const f = fight(3003050, 3, 0, [1105, 1107])
  const { moves, ticks, all } = f.go()
  assert.deepEqual(
    moves.map((e) => e.enemyMove.id),
    [300305002, 300305004, 300305005],
  )
  assert.equal(moves[0].enemyMove.afflicted.length, 2)
  assert.ok(moves[0].enemyMove.afflicted.every((t) => t.effects.length === 1))
  assert.ok(moves[1].enemyMove.afflicted.every((t) => t.effects.length === 2))
  assert.equal(ticks.length, 4)
  assert.ok(!all.some((e) => e.action === 'F' || e.incoming))
  assert.ok(!f.st.units.some((u) => u.custom.enemyEnergy))
  for (const tick of ticks) {
    assert.equal(tick.trigger, 1.25)
    assert.equal(tick.left, 0)
    close(tick.incoming[0].damage.raw, base * 1.2 * 1.25 * tick.stacks)
  }
  assert.deepEqual(Object.keys(f.st.custom[1105].threats), [])
})
test('a completely resisted attack switches the AI to reapplication. Seeded affliction choices are reproducible', () => {
  const f = fight(3003050, 3, 1)
  const { moves, ticks } = f.go()
  assert.deepEqual(
    moves.map((e) => e.enemyMove.id),
    [300305002, 300305001, 300305002],
  )
  assert.equal(ticks.length, 0)
  const sequence = () => {
    const g = fight(3003050, 1, 0, [1105, 1107, 1102, 1208])
    g.st.rng = randomState(571, 1)
    return g.go().moves[0].enemyMove.afflicted
  }
  assert.deepEqual(sequence(), sequence())
})
test('Alien Dream heals and skips the hero turn. A direct attack deals 50% more once and wakes the target', () => {
  const f = fight(3003040)
  f.st.units[0].nextAv = 225
  f.st.custom[1105].hpRatio = 0.4
  const { ticks, moves } = f.go()
  assert.equal(moves[1].incoming, undefined)
  assert.equal(moves[1].enemyMove.afflicted[0].effects[0].kind, 'sleep')
  assert.equal(ticks[0].kind, 'sleep')
  close(ticks[0].healed, 14000)
  assert.ok(moves[2].incoming[0].woke)
  close(moves[2].incoming[0].damage.taken, ((base * 4.2) / 2) * 1.5)
  assert.ok(!f.st.custom[1105].threats.sleep)
  assert.equal(f.st.units[0].custom.enemyEnergy.credited, 20)
})
test('a second hit upgrades Reverberation, delays by 70%, then Heaven’s Fall consumes the control', () => {
  const f = fight(2013020)
  const { moves } = f.go()
  assert.equal(moves[1].incoming[0].effects[0].kind, 'reverberation')
  const delay = moves[2].incoming[0].effects.find((x) => x.kind === 'strong')
  close(delay.delay, 700)
  const mandate = moves.find((e) => e.enemyMove.id === 201302004)
  assert.ok(mandate)
  close(mandate.incoming[0].damage.raw, base * 6)
  assert.equal(mandate.incoming[0].regeneration.base, 20)
  assert.equal(f.st.custom[1105].threats.strong, undefined)
})
test('a DOT tick neither wakes sleep nor upgrades Reverberation', () => {
  const f = fight(undefined, 1)
  const api = hookApi(f.st, f.ctx, 0)
  for (const kind of ['burn', 'sleep', 'reverberation'])
    inflict(api, { position: 0, strength: 100, effect: { kind, turns: 2, scale: 1 } }, true)
  f.st.units[0].nextAv = 55
  const { ticks } = f.go()
  assert.deepEqual(
    ticks.map((t) => t.kind),
    ['burn', 'sleep'],
  )
  assert.equal(api.custom.threats.reverberation.left, 1)
  assert.equal(api.custom.threats.sleep.left, 1)
  assert.equal(api.custom.threats.strong, undefined)
})
