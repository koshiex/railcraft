import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, cloneState } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
function fight(res = 0, sample, override, ids = [1105]) {
  const f = setup(ids, {
    options: { details: true },
    stats: ids.map(() => ({ hp: 10000, def: 1100, spd: 20, effectRes: res })),
    enemy: {
      behavior: 'sam',
      allowBreak: true,
      scriptAttack: 610.105752,
      level: 90,
      spd: 158.4,
      maxHp: 1752061,
      toughness: 200,
      incoming: override,
    },
  })
  if (sample != null) f.st.rng = randomState(3001, sample)
  f.st.units[0].nextAv = 169
  advance(f.st, f.ctx)
  return f
}
const logs = (f) => logToArray(f.st.log)
const burn = (f) => logs(f).filter((e) => e.action === 'burn')
function next(f, extra = false) {
  const u = f.st.units[0]
  f.st.enemy.nextAv = 1100
  f.st.pending = null
  u.nextAv = f.st.av + 50
  if (extra) u.custom.extraTurn = true
  advance(f.st, f.ctx)
}
test('Sam skill 05 causes one separate burn per normal turn for three turns', () => {
  const f = fight()
  const hit = logs(f).find((e) => e.sam?.skills?.includes(5))
  assert.deepEqual(hit.incoming[0].burn, { chance: 1, success: true })
  assert.equal(burn(f).length, 1)
  const energy = f.st.units[0].energy
  const twin = { st: cloneState(f.st), ctx: f.ctx }
  next(f, true)
  assert.equal(burn(f).length, 1)
  next(f)
  next(f)
  next(f)
  assert.deepEqual(
    burn(f).map((e) => e.burn.left),
    [2, 1, 0],
  )
  for (const e of burn(f)) {
    close(e.burn.amount, 244.0423008)
    close(e.burn.before - e.burn.after, 0.02440423008)
    assert.equal(e.damage, 0)
    assert.equal(e.incoming, undefined)
  }
  close(f.st.units[0].energy, energy)
  next(twin)
  assert.deepEqual(
    burn(twin).map((e) => e.burn.left),
    [2, 1],
  )
})
test('Sam burn refreshes, never stacks. Templates and full resistance prevent application', () => {
  assert.equal(burn(fight(1)).length, 0)
  assert.equal(burn(fight(0, 0, { target: 'all', hpLoss: 0, energy: 0 })).length, 0)
  const f = fight(0.6)
  f.st.units[0].nextAv = 253
  f.st.pending = null
  advance(f.st, f.ctx)
  assert.deepEqual(
    burn(f).map((e) => e.burn.left),
    [2, 2],
  )
})
test('Sam burn respects EHR, independent seeded draws and per-recipient resistance', () => {
  const results = []
  for (let i = 0; i < 100; i++) {
    const f = fight(0.6, i)
    const receipt = logs(f).find((e) => e.sam?.skills?.includes(5)).incoming[0]
    close(receipt.burn.chance, 0.6336)
    results.push(receipt.burn.success)
    assert.equal(burn(f).length, Number(receipt.burn.success))
  }
  assert.ok(results.some(Boolean) && results.some((x) => !x))
  const two = fight(0.6, 20, undefined, [1105, 1002])
  assert.equal(logs(two).find((e) => e.sam?.skills?.includes(5)).incoming[0].burn.success, results[20])
})
test('Burn on Blade can release a follow-up but cannot trigger Clara counter', () => {
  const f = fight(0, undefined, undefined, [1205])
  assert.equal(burn(f).length, 1)
  assert.ok(logs(f).some((e) => e.av === 169 && e.action === 'F'))
  const c = fight(0, undefined, undefined, [1107])
  assert.equal(logs(c).filter((e) => e.av === 169 && e.action === 'F').length, 0)
})
