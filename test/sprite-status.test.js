import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, logToArray, hookApi } from '../vendor/engine2/sim.js'
import { recipient } from '../vendor/engine2/recipients.js'
import { inflict } from '../vendor/engine2/enemy-effects.js'

function group(id = 8007, huohuo = false) {
  const ids = huohuo ? [id, 1217] : [id]
  const f = setup(ids, {
    cycles: 1,
    enemy: { attacks: 'auto', attackId: 1002017, spd: 20 },
    stats: ids.map(() => ({ spd: 20, def: 1000, hp: 6000, effectRes: 0 })),
  })
  if (!f.st.custom[id].sprite) f.cast('skill')
  const owner = hookApi(f.st, f.ctx, 0)
  // Isolate the regular spirit clock. Support at 100% advances a hero
  // and would add another healing trigger unrelated to the two turns.
  if (id === 8007) owner.custom.charge = 10
  const pet = recipient(owner, 4)
  if (pet.timer) pet.timer.nextAv = 50
  function apply(kind, where = pet) {
    return inflict(
      where,
      { position: 0, strength: 800, effect: { kind, scale: 1, amount: 0.2, turns: 1 } },
      true,
    )[0]
  }
  function play() {
    advance(f.st, f.ctx)
    return logToArray(f.st.log)
  }
  return { ...f, owner, pet, apply, play }
}
test('Freeze on Mem only ticks on its own turn, with no hit energy, then leaves the next turn 50% closer', () => {
  const { apply, owner, pet, play } = group()
  assert.ok(apply('freeze').success)
  const when = 50 + 5000 / pet.timer.spd
  assert.ok(!owner.custom.threats)
  const events = play()
  const frozen = events.find((e) => e.affliction)
  assert.equal(frozen.av, 50)
  const [loss] = frozen.affliction.incoming
  assert.equal(loss.charId, '18007')
  assert.equal(loss.owner, '8007')
  close(loss.damage.taken, 400)
  assert.equal(loss.regeneration, undefined)
  assert.equal(owner.unit.custom.enemyEnergy, undefined)
  close(events.find((e) => e.action === 'M').av, when)
})
test('Entanglement ticks before Mem acts. Only a simultaneous Freeze consumes the actual turn', () => {
  for (const freeze of [false, true]) {
    const { pet, apply, play } = group()
    if (freeze) apply('freeze')
    assert.ok(apply('entangle').success)
    const next = freeze ? 50 + 5000 / pet.timer.spd : 50
    const events = play()
    const ticks = events.filter((e) => e.affliction)
    assert.deepEqual(
      ticks.map((e) => e.affliction.kind),
      freeze ? ['entangle', 'freeze'] : ['entangle'],
    )
    assert.equal(ticks[0].av, 50)
    assert.equal(ticks[0].affliction.incoming[0].regeneration, undefined)
    assert.equal(pet.custom.threats.entangle, undefined)
    close(events.find((e) => e.action === 'M').av, next)
  }
})
test('Huohuo dispels Freeze for a sprite at turn start and gains two Energy for each of two turns', () => {
  const { apply, st, play } = group(8007, true)
  const start = st.units[1].energy
  assert.ok(apply('freeze').success)
  const events = play()
  assert.equal(
    events.some((e) => e.affliction),
    false,
  )
  assert.equal(events.find((e) => e.action === 'M').av, 50)
  close(st.units[1].energy - start, 4)
  assert.equal(st.custom[1217].cleanses, 5)
})
test('Ica ignores debuffs. Evey, Garmentmaker in her special state, and Fever block crowd control only', () => {
  for (const [id, flag] of [[1409], [1413], [1402, 'stance'], [1512, 'fever']]) {
    const { owner, pet, apply } = group(id)
    if (flag) owner.custom[flag] = true
    assert.equal(apply('freeze').success, false)
    assert.equal(apply('defDown').success, id !== 1409)
    assert.equal(owner.getBuff('incoming:defDown'), null)
    if (id === 1413) {
      owner.custom.memoria = 16
      assert.equal(apply('stun', owner).success, false)
    }
    if (id === 1512) assert.equal(apply('stun', owner).success, false)
    assert.equal(!!pet.custom.threats?.freeze, false)
  }
})
test('a summon skill frees an existing spirit, without resetting its HP pool, clock or burning status', () => {
  const { apply, pet, cast, play } = group()
  apply('freeze')
  apply('burn')
  const sprite = pet.custom
  cast('skill')
  assert.equal(pet.master.custom.sprite, sprite)
  assert.equal(sprite.threats.freeze, undefined)
  const events = play()
  assert.equal(events.find((e) => e.action === 'M').av, 50)
  assert.equal(events.find((e) => e.affliction)?.affliction.kind, 'burn')
})
test('the death of a spirit from DOT removes its turn and does not flag the hero as defeated', () => {
  const { apply, owner, pet, play } = group()
  pet.custom.hpRatio = 0.001
  const clock = owner.unit.nextAv
  apply('burn')
  const events = play()
  assert.equal(
    events.some((e) => e.action === 'M'),
    false,
  )
  assert.equal(owner.custom.sprite, null)
  assert.equal(owner.unit.custom.received, undefined)
  assert.equal(owner.unit.custom.spriteReceived.defeats, 1)
  close(owner.unit.nextAv, clock - 2500 / owner.unit.spdCur)
})
