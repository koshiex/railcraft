import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

const ids = [1105, 1102, 1001, 1106]
const stats = ids.map(() => ({ hp: 65000, def: 3000, spd: 4, effectRes: 1, energyRegen: 0 }))
function combat(id, cycles = 3, count = 4) {
  const f = setup(ids.slice(0, count), { stats, cycles, enemy: { attacks: 'auto', attackId: id, spd: 100 } })
  function play() {
    advance(f.st, f.ctx)
    const events = logToArray(f.st.log)
    return events.filter((e) => e.enemyMove)
  }
  return { ...f, play }
}
test('left and right edge sweeps and a split all-party hit respect team size', () => {
  for (let size = 1; size <= 4; size++) {
    const [left, right, split] = combat(4013010, 3, size)
      .play()
      .filter((e) => e.incoming)
    const subset = ids.slice(0, size).map(String)
    assert.deepEqual(
      left.incoming.map((x) => x.charId),
      subset.slice(0, 3),
    )
    assert.deepEqual(
      right.incoming.map((x) => x.charId),
      subset.toReversed().slice(0, 3),
    )
    for (const t of split.incoming) {
      close(t.damage.raw, (12 * 552.320784) / size)
      assert.equal(t.regeneration.base, 20)
    }
  }
})
test('two separate marked victims each receive one 4.5× hit and 20 base. A single remaining hero is hit only once', () => {
  for (const count of [1, 2, 4]) {
    const f = combat(402302001, 2, count)
    f.st.rng = randomState(33, 2)
    const [, lock, blast] = f.play()
    assert.equal(blast.incoming.length, Math.min(2, count))
    assert.deepEqual(
      lock.enemyMove.aimed,
      blast.incoming.map((r) => r.charId),
    )
    for (const t of blast.incoming) {
      close(t.damage.raw, 4.5 * 552.320784)
      assert.equal(t.regeneration.base, 20)
    }
  }
})
test('the chain is shared only among the first mark and attackers while charging', () => {
  const f = combat(3003030, 5)
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 2 })
  f.st.units[1].nextAv = 420
  const lock = f.play().at(-1)
  assert.notEqual(lock.enemyMove.aim, '1102')
  f.cast('basic', 1)
  f.st.units[1].nextAv = 800
  const split = f.play().at(-1)
  assert.deepEqual(
    split.incoming.map((x) => x.charId),
    [lock.enemyMove.aim, '1102'],
  )
  for (const t of split.incoming) close(t.damage.raw, (552.320784 * 15) / 2)
})
test('decaying shadow spends two intervals charging and loses one bounce per separate hero attack', () => {
  for (const hits of [0, 2, 9]) {
    const f = combat(800304016, 5)
    f.st.units[1].nextAv = 360
    f.play()
    for (let j = 0; j < hits; j++) f.cast('basic', 1)
    f.st.units[1].nextAv = 800
    const end = f.play().at(-1)
    assert.equal(end.av, 500)
    assert.equal(end.enemyMove.id, hits === 9 ? 800304007 : 800304005)
    if (hits === 9) assert.equal(end.incoming, undefined)
    else {
      assert.equal(end.targeting.path.length, 9 - hits)
      assert.equal(
        end.incoming.reduce((s, r) => s + r.regeneration.base, 0),
        (9 - hits) * 5,
      )
    }
  }
})
test('a charged whirlwind scales with attacks received during the preparation, not with animation hit count', () => {
  for (const n of [0, 1, 3]) {
    const f = combat(4063010, 2)
    f.st.units[1].nextAv = 130
    f.play()
    for (let i = 0; i < n; i++) f.cast('basic', i)
    f.st.units[1].nextAv = 900
    const storm = f.play().at(-1)
    assert.equal(storm.av, 250)
    assert.equal(storm.enemyMove.id, 406301004)
    close(storm.incoming[0].damage.raw, (3.5 + 2 * (5 - n)) * 552.320784)
    assert.equal(f.play().filter((e) => e.enemyMove.id === 406301005).length, n)
  }
})
test('a wind storm skips heroes who resisted Wind Shear. Missing targets do not produce rewards or counters', () => {
  const f = combat(8003050, 2)
  const events = f.play()
  assert.equal(events.at(-1).incoming, undefined)
  assert.equal(events.filter((e) => e.incoming).length, 1)
})
