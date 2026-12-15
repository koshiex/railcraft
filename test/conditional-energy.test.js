import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, hookApi } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { pairOf } from '../vendor/engine2/aggro.js'
import { inflict } from '../vendor/engine2/enemy-effects.js'

const base = 552.320784
const ids = [1102, 1001, 1105]
function scenario(attackId, cycles = 2, count = 1, res = 0) {
  const f = setup(ids.slice(0, count), {
    enemy: { level: 80, spd: 100, attackId, attacks: 'auto' },
    cycles,
    stats: ids.map(() => ({ def: 1000, hp: 50000, effectRes: res, energyRegen: 0, spd: 10 })),
  })
  function events() {
    advance(f.st, f.ctx)
    return logToArray(f.st.log).filter((e) => e.enemyMove)
  }
  return { ...f, events }
}
test('the extra hit on a burning victim grants its own 10 without affecting adjacent party members', () => {
  const f = scenario(1023010, 4, 2)
  const [slash, , , ash] = f.events()
  const focus = slash.targeting.focus
  const main = ash.incoming.find((t) => t.charId === focus)
  const other = ash.incoming.find((t) => t.charId !== focus)
  assert.equal(main.regeneration.base, 20)
  assert.equal(other.regeneration.base, 10)
  close(main.damage.raw, 5 * base * 1.2)
  close(other.damage.raw, 3 * base * 1.2)
  assert.equal(main.bonus, 'burn')
  assert.equal(f.st.custom[focus].threats.burn, undefined)
})
test('enhanced Frosty Rain only amplifies the following strike if its target was actually frozen', () => {
  for (const res of [0, 1]) {
    const f = scenario(8003010, 2, 1, res)
    const [strike, , rain, after] = f.events()
    assert.equal(strike.incoming[0].regeneration.base, 10)
    assert.equal(rain.incoming[0].regeneration.base, 15)
    assert.equal(after.incoming[0].regeneration.base, res ? 10 : 20)
    close(after.incoming[0].damage.raw, (res ? 2.5 : 3.5) * base)
  }
})
test('Direwolf rolls ten independent Bleed applications capped at ten, but awards only one 20-energy packet', () => {
  const f = scenario(1013020)
  const [open, , saw] = f.events()
  assert.equal(open.incoming[0].effects[0].turns, 2)
  const bleed = saw.incoming[0].effects[0]
  assert.equal(bleed.attempts, 10)
  assert.equal(bleed.stacks, 10)
  assert.equal(saw.incoming[0].regeneration.base, 20)
  const results = new Set()
  for (let index = 0; index < 12; index++) {
    const b = scenario(1013020)
    b.st.rng = randomState(203, index)
    const hit = b.events()[2].incoming[0]
    results.add(hit.effects[0].landed)
    assert.equal(hit.regeneration.base, 20)
  }
  assert.ok(results.size >= 3)
})
test('Kafka prefers a Shocked target and spreads the shock to adjacent units', () => {
  const f = scenario(2004010, 2, 3)
  const events = f.events()
  const strike = events[0],
    blast = events.find((e) => e.enemyMove.id === 200401002)
  assert.equal(blast.targeting.focus, strike.targeting.focus)
  assert.equal(blast.incoming.length, 3)
  for (const t of blast.incoming.slice(1)) assert.equal(t.effects[0].kind, 'shock')
})
test('Pegasus taunt collapses six split portions to one 20-energy packet. Zandar displaces a distinct second hero', () => {
  const f = scenario(402302001, 2, 3)
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 1 })
  const last = f.events().at(-1)
  assert.deepEqual(last.enemyMove.aimed, [String(ids[1])])
  assert.equal(last.incoming[0].regeneration.base, 20)
  close(last.incoming[0].damage.raw, 4.5 * base)
  const pair = pairOf(f.st, f.ctx, 0, true)
  assert.equal(pair[0], 1)
  assert.notEqual(pair[1], 1)
})
test('a parrying Yunli is immune to control, a frozen Yunli gains hit energy but cannot counter', () => {
  for (const parry of [false, true]) {
    const f = setup([1221], {
      cycles: 1,
      enemy: { attackId: 1002017, attacks: 'auto', spd: 100 },
      stats: [{ spd: 20, hp: 10000 }],
    })
    f.st.custom[1221].parry = parry
    const [effect] = inflict(
      hookApi(f.st, f.ctx, 0),
      { effect: { kind: 'freeze', scale: 1 }, position: 0, strength: 300 },
      true,
    )
    assert.equal(effect.success, !parry)
    advance(f.st, f.ctx)
    assert.equal(f.st.units[0].custom.enemyEnergy.credited, 10)
    assert.equal(
      logToArray(f.st.log).some((e) => e.action === 'F'),
      parry,
    )
  }
})
test('the Mother of Swarms uses her 1.5× gestation clock once and switches to rain', () => {
  const f = scenario(4053020, 4)
  const moves = f.events()
  assert.deepEqual(
    moves.map((e) => [e.enemyMove.id, e.av]),
    [
      [405302001, 100],
      [405302002, 100],
      [405302001, 200],
      [405302003, 200],
      [405302004, 350],
      [405302004, 450],
    ],
  )
})
