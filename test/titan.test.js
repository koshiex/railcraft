import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, cloneState, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { nextNikador } from '../vendor/engine2/nikador.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'

const stage = catalog.stages.find((s) => s.key === '12.2.2')
const { enemy } = configuration(withWave(presets[0].profile, stage, 0, false, true))
const atk = 625.5117
const period = 10000 / 158.4
function fixture(ids = [1105, 1009, 1211, 1106], change = {}) {
  const f = setup(ids, {
    enemy: { ...enemy, copies: false, ...change },
    options: { details: true },
    // Unit zero is the fixed clock in tick(). Let other heroes be delayed.
    stats: ids.map((_, i) => ({
      hp: 30000,
      def: 1150,
      spd: 30,
      energyRegen: 0,
      ...(i === 0 ? { effectRes: 1 } : {}),
    })),
  })
  function tick(time) {
    f.st.pending = null
    f.st.units[0].nextAv = time
    advance(f.st, f.ctx)
    return logToArray(f.st.log).filter((x) => x.nikador)
  }
  function cast(slot = 'basic', actor = 0, hits = 1, attack = true) {
    const a = hookApi(f.st, f.ctx, actor)
    return a.cast(
      {
        ...a.skillOf('basic'),
        slot,
        hits: attack
          ? [{ target: 'single', dmgType: slot, scaling: 'atk', element: 'Thunder', mult: 1, count: hits }]
          : [],
        toughness: { single: 0 },
        energyGain: 0,
      },
      { code: slot, noEnergy: true, noSP: true },
    )
  }
  return { ...f, tick, cast }
}
test('WithHearse cycles six ordinary actions per bar, with an extra action only if uninterrupted', () => {
  for (const [phase, expected] of [
    [1, [12, 13, 14, 5, 6, 11, 12, 13]],
    [2, [14, 5, 6, 11, 12, 13, 14, 5]],
  ]) {
    const f = fixture()
    if (phase === 2) f.st.enemy.phase = 2
    const turns = f.tick(270)
    assert.deepEqual(
      turns.map((e) => e.nikador),
      expected,
    )
    assert.deepEqual(
      turns.map((e) => !!e.extraAction),
      expected.map((_, i) => !!(i % 2)),
    )
    const expectedTime = phase === 1 ? [63.13, 126.26, 205.18, 268.31] : [63.13, 142.05, 205.18, 268.31]
    for (const [i, e] of turns.entries()) assert.equal(e.av, expectedTime[i >> 1])
  }
})
test('If the first volley was interrupted on bar one, Skill12 precedes preparation. Bar two can skip discharge', () => {
  const en = {}
  const next = (first) => nextNikador(en, first)
  assert.equal(next(true), 12)
  assert.equal(next(false), 13)
  assert.equal(next(true), 14)
  assert.equal(next(true), 12)
  assert.equal(next(false), 5)
  const second = { phase: 2 }
  assert.equal(nextNikador(second, true), 14)
  assert.equal(nextNikador(second, true), 13)
  assert.equal(nextNikador(second, false), 11)
  assert.equal(nextNikador(second, true), 12)
  assert.equal(nextNikador(second, false), 13)
  assert.equal(nextNikador(second, true), 14)
})
test('Skill05 is paid before Glory, Skill06 is divided among the active team, then Skill11 hits neighbours', () => {
  for (const n of [1, 2, 3, 4]) {
    const f = fixture([1105, 1009, 1211, 1106].slice(0, n))
    f.st.enemy.phase = 2
    const [, charge] = f.tick(65)
    assert.equal(charge.nikador, 5)
    assert.deepEqual(charge.warArmor, [12])
    assert.deepEqual(charge.maxArmor, [12])
    for (const h of charge.incoming) {
      close(h.damage.raw, 0.8 * atk)
      close(h.energyAfter - h.energyBefore, 5)
    }
    for (const u of f.st.units) u.energy = 0
    assert.equal(f.tick(142).length, 2)
    const [, , hit, blast] = f.tick(143)
    assert.equal(hit.titanBonus, true)
    assert.equal(hit.incoming.length, n)
    for (const h of hit.incoming) {
      close(h.damage.raw, (14 * atk * 1.2) / n)
      close(h.energyAfter - h.energyBefore, 15 * 1.1)
    }
    assert.deepEqual(hit.warArmor, [7])
    assert.equal(blast.nikador, 11)
    for (const h of blast.incoming) {
      close(h.damage.raw, (h.charId === blast.targeting.focus ? 1.6 : 1.4) * atk)
      close(h.energyAfter - h.energyBefore, 10)
    }
    close(f.stats().energyRegen, 0)
    assert.equal(f.st.enemy.armor, 7)
  }
})
test('One level of Glory is immediate, the second applies to the skill itself. Stacks stay capped and are personal.', () => {
  const f = fixture()
  const normal = f.cast().damage
  f.tick(130)
  const other = cloneState(f.st)
  assert.equal(f.st.enemy.armor, 12)
  close(f.stats().elementDmg, 0.3)
  close(f.stats().energyRegen, 0.1)
  const one = f.cast('basic', 0, 3)
  assert.equal(one.glory, 1)
  assert.deepEqual(one.warArmor, [11])
  close(one.damage, (normal * 3 * 1.3 * 0.7) / 0.9)
  const two = f.cast('skill')
  assert.equal(two.glory, 2)
  assert.deepEqual(two.warArmor, [9])
  close(two.damage, (normal * 1.6 * 0.7) / 0.9)
  f.cast('skill')
  assert.equal(f.st.enemy.armor, 7)
  close(f.stats().energyRegen, 0.2)
  close(f.stats(1).energyRegen, 0.1)
  assert.equal(f.cast('ult', 1).glory, 2)
  close(f.stats(1).dmgBonus.all, 0.6)
  close(f.stats(1).elementDmg, 0.6 + 0.18) // Asta's team Fire trace.
  f.cast('skill', 2, 1, false)
  close(f.stats(2).elementDmg, 0.6)
  assert.equal(f.st.enemy.armor, 5)
  assert.equal(other.enemy.armor, 12)
  close(hookApi(other, f.ctx, 0).stats().energyRegen, 0.1)
})
test('Titan shatter at one layer delays the enemy once and refunds the party. Glory survives until Skill06.', () => {
  const f = fixture()
  f.tick(130)
  f.cast('basic')
  for (let i = 0; i < 5; i++) f.cast('skill')
  assert.equal(f.st.enemy.armor, 1)
  for (const u of f.st.units) u.energy = 0
  f.st.units[2].energy = f.ctx.members[2].energyMax - 1
  const row = f.cast('skill')
  assert.equal(f.st.enemy.armor, 0)
  close(f.st.enemy.nextAv, period * 3.35)
  assert.deepEqual(row.shattered, [0])
  close(row.armorLoss[0].amount, 1550260.7)
  assert.equal(row.armorEnergy, undefined)
  assert.equal(row.titanEnergy.length, 4)
  for (const [i, m] of f.ctx.members.entries()) {
    const expected = i === 2 ? 1 : m.energyMax * 0.15
    close(row.titanEnergy[i].amount, expected)
    close(f.st.units[i].energy, i === 2 ? m.energyMax : expected)
  }
  close(f.stats().elementDmg, 0.6)
  const after = f.cast()
  close(after.armorLoss[0].amount, 155026.07)
  assert.equal(after.titanEnergy, undefined)
  close(f.st.enemy.nextAv, period * 3.35)
  const hit = f.tick(213).find((x) => x.nikador === 6)
  assert.ok(!hit.titanBonus)
  for (const h of hit.incoming) close(h.damage.raw, (14 * atk) / 4)
  close(f.stats().elementDmg, 0)
  assert.equal(f.st.enemy.armor, 7)
})
test('A normal titan shatter restores only the attacker, and special resources never receive the full-team refund', () => {
  const f = fixture([1105, 1308, 1211, 1106])
  for (let i = 0; i < 7; i++) f.cast()
  close(f.st.units[0].energy, f.ctx.members[0].energyMax * 0.15)
  close(f.st.units[2].energy, 0)
  f.tick(138)
  for (const u of f.st.units) u.energy = 0
  let row
  for (let i = 0; i < 6; i++) row = f.cast('skill')
  assert.equal(row.titanEnergy.length, 3)
  assert.ok(!row.titanEnergy.some((x) => x.charId === '1308'))
  close(f.st.units[1].energy, 0)
})
test('A bar transition cancels Glory and the pending discharge but leaves unrelated buffs in place', () => {
  const f = fixture()
  f.tick(130)
  f.st.units[0].buffs.push({ key: 'test', stat: 'energyRegen', value: 0.12, stacks: 1 })
  close(f.stats().energyRegen, 0.22)
  f.st.enemy.damage = enemy.maxHp - 1
  f.cast()
  assert.equal(f.st.enemy.phase, 2)
  close(f.stats().energyRegen, 0.12)
  assert.equal(f.st.enemy.armor, 7)
  const next = f.tick(135).slice(-2)
  assert.deepEqual(
    next.map((x) => x.nikador),
    [14, 5],
  )
  close(f.stats().energyRegen, 0.22)
})

test('Enhanced Skill grants the second stack before impact. Enhanced Basic and Follow-up only spend existing stacks', () => {
  for (const [slot, stacks] of [
    ['enhancedBasic', 1],
    ['talent', 1],
    ['enhancedSkill', 2],
  ]) {
    const f = fixture()
    f.tick(128)
    const row = f.cast(slot)
    assert.equal(row.glory, stacks, slot)
    assert.equal(f.st.enemy.armor, 12 - stacks)
    close(f.stats().energyRegen, 0.1 * stacks)
  }
})

test('The carrier reads InTurn at the bar change. Only the first action keeps the flag', () => {
  for (const [hp, expected] of [
    [500, [12, 13, 11]],
    [800, [12, 13, 14, 5]],
  ]) {
    const f = fixture([1107])
    f.st.enemy.damage = enemy.maxHp - hp
    const attacks = f.tick(68)
    assert.deepEqual(
      attacks.map((e) => e.nikador),
      expected,
    )
    assert.ok(attacks.every((e) => e.av === 63.13))
    const phases = logToArray(f.st.log).filter((e) => e.phase)
    assert.equal(phases.length, 1)
    assert.equal(phases[0].phase.hp, enemy.maxHp)
    assert.equal(f.st.enemy.phase, 2)
    const next = f.tick(145).slice(-2)
    assert.deepEqual(
      next.map((e) => e.nikador),
      hp === 500 ? [12, 13] : [6, 11],
    )
  }
})
test('A DoT ending the first bar on the boss clock skips the attack of the old bar', () => {
  const f = fixture()
  f.st.enemy.damage = enemy.maxHp - 1
  f.st.enemy.dots.push({
    position: 0,
    key: 'shock',
    owner: 0,
    remaining: 1,
    hit: { scaling: 'atk', dmgType: 'dot', element: 'Thunder', mult: 1 },
  })
  const attacks = f.tick(68)
  assert.deepEqual(
    attacks.map((e) => e.nikador),
    [13, 11],
  )
  assert.equal(f.st.enemy.phase, 2)
  close(f.st.enemy.nextAv, 2 * period)
})
