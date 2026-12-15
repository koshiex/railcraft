import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, hookApi } from '../vendor/engine2/sim.js'
import { consumeHp } from '../vendor/engine2/health.js'

const foe = {
  name: 'Цель',
  maxHp: 1e8,
  spd: 30,
  level: 80,
  weak: [],
  toughness: 300,
  res: { Fire: 0, Physical: 0, Thunder: 0 },
}
const enemy = { maxHp: 1, defeatAll: true, nextWave: { mode: 'normal', foes: [foe] } }
const cone = (id, rank = 1) => ({ lightcone: { id: String(id), superimposition: rank } })
function fight(ids, opts = {}) {
  return setup(ids, {
    enemy,
    stats: [{ spd: 240 }, ...ids.slice(1).map(() => ({ energyRegen: 0.2 }))],
    sp: 2,
    ...opts,
  })
}
function cross(b) {
  b.cast('basic')
  advance(b.st, b.ctx)
  assert.ok(b.st.transition)
}
test('Past Self in Mirror grants a single fixed 20 on each wave even with a second copy and ERR', () => {
  const b = fight([1105, 1009, 1303], { gear: [{}, cone(23019), cone(23019, 5)] })
  close(b.st.units[1].energy, 20)
  cross(b)
  close(b.st.units[1].energy, 40)
  close(b.st.units[2].energy, 40)
})
test('She Already Shut Her Eyes restores the lost portion of each pool, including the wearer', () => {
  for (const [rank, ratio] of [
    [1, 0.8],
    [5, 1],
  ]) {
    const b = fight([1105, 1104], { gear: [{}, cone(23011, rank)] })
    const api = hookApi(b.st, b.ctx, 1)
    consumeHp(api, 0, 0.5)
    consumeHp(api, 1, 0.3)
    cross(b)
    close(b.st.custom[1105].hpRatio, 0.5 + 0.5 * ratio)
    close(b.st.custom[1104].hpRatio, 0.7 + 0.3 * ratio)
    assert.ok(b.st.units[1].custom.restored > 0)
  }
})
test('Elation cones grant fixed personal Energy and one skill point per wave on signature and other wearers', () => {
  for (const ids of [
    [1105, 1502, 1513],
    [1105, 1501, 1502],
  ]) {
    const b = fight(ids, { gear: [{}, cone(23054), cone(23064)] })
    assert.equal(b.st.sp, 3)
    assert.equal(b.st.units[1].energy, 15)
    cross(b)
    assert.equal(b.st.sp, 5)
    assert.equal(b.st.units[1].energy, 30)
  }
})
test('Every first turn of a wave earns 20 fixed energy for Purgatory, only when the wearer acts', () => {
  for (const id of [1106, 1507]) {
    const b = fight([1105, id], { gear: [{}, cone(23059)] })
    b.st.units[1].turns = 3
    b.st.units[1].energy = 0
    cross(b)
    const u = b.st.units[1]
    assert.equal(u.energy, 0)
    const a = hookApi(b.st, b.ctx, 1)
    u.turns++
    a.member.hooks.onTurnStart(a)
    assert.equal(u.energy, 20)
    u.turns++
    a.member.hooks.onTurnStart(a)
    assert.equal(u.energy, 20)
  }
})
test('Robin receives her technique Energy twice but only advances at battle start', () => {
  const b = fight([1101, 1309], { options: { techniques: true } })
  close(b.st.units[1].energy, 6)
  close(b.st.units[1].nextAv, 75)
  cross(b)
  close(b.st.units[1].energy, 14.4) // two entries plus the ally attack, all with ERR
  close(b.st.units[1].nextAv, 100)
})
for (const id of [1310, 1308, 1220, 1408, 1510, 1506]) {
  test('Every wave technique for ' + id + ' leaves one-time resources on the opening wave', () => {
    const b = setup([id, 1101], {
      enemy,
      stats: [{ spd: 200 }, { energyRegen: 0.2 }],
      options: { techniques: true },
      sp: 2,
    })
    if (id === 1510) {
      assert.equal(b.st.units[0].energy, 30)
      b.st.custom[1510].uses = 0
      b.cast('basic', 1)
    }
    advance(b.st, b.ctx)
    const strikes = logToArray(b.st.log).filter((t) => t.action === 'T')
    assert.deepEqual(
      strikes.map((t) => t.wave),
      [1, 2],
    )
    if (id === 1510) {
      assert.ok(strikes.every((t) => t.damage === 0 && t.skillId === '151002'))
      assert.equal(b.st.units[0].energy, 65)
      assert.equal(b.st.custom[1510].uses, 1)
      assert.equal(b.st.sp, 3)
    } else for (const t of strikes) assert.ok(t.damage > 0)
    if (id === 1310 || id === 1308) close(strikes[1].targetBars[1], 80)
    if (id === 1310) assert.equal(b.st.enemy.debuffs.find((d) => d.key === 'ff:weak').remaining, 2)
    if (id === 1408) {
      assert.equal(b.st.sp, 3)
      close(b.st.units[1].energy, 25)
      assert.equal(b.st.custom[1408].scourge, 2)
    }
    if (id === 1308) assert.equal(b.st.custom[1308].overflow, 1)
  })
}

test('Moze returns from Departed when Prey falls and advances 30% on wave entry', () => {
  const b = fight([1223, 1105], { stats: [{ spd: 100 }, { spd: 60 }] })
  b.act('E')
  advance(b.st, b.ctx)
  assert.equal(b.st.custom[1223].departed, false)
  assert.equal(b.st.custom[1223].charges, 0)
  assert.equal(b.st.pending.unit, 0)
  close(b.st.av, 140)
})
test('The Khaslana countdown is one exception to the general AV reset', () => {
  const b = fight([1408, 1105], { enemy: { ...enemy, maxHp: 680, turbulence: 'echo' } })
  b.cast('basic', 1)
  const api = hookApi(b.st, b.ctx, 0)
  b.st.av = 140
  api.setEnergy(12)
  b.cast('ult')
  const timer = b.st.timers.find((t) => t.id === 'phainon:khaslana')
  timer.nextAv = 160
  advance(b.st, b.ctx)
  assert.equal(b.st.transition.at, 150)
  assert.equal(logToArray(b.st.log).find((e) => e.wave === 2 && e.charId === '1408').av, 160)
  assert.equal(b.st.custom[1408].turn, 8)
})

test('Moze loses Prey during Khaslana, rejoins the order after the countdown and keeps the right advance', () => {
  for (const two of [false, true]) {
    const group = two
      ? { ...enemy, maxHp: 2300 }
      : { ...foe, maxHp: 2300, defeatAll: true, count: 2, sides: [foe] }
    const b = fight([1223, 1408], { enemy: group, stats: [{ spd: 160 }, { spd: 60 }], cycles: 6 })
    b.act('E')
    assert.ok(b.st.custom[1223].departed)
    hookApi(b.st, b.ctx, 1).setEnergy(12)
    b.cast('ult', 1)
    assert.equal(b.st.shared.territory, 1)
    advance(b.st, b.ctx)
    assert.ok(!b.st.custom[1223].departed)
    assert.equal(b.st.shared.territory, undefined)
    assert.equal(b.st.custom[1408].turn, 8)
    assert.equal(b.st.pending?.unit, 0)
    const end = logToArray(b.st.log).find((e) => e.action === 'Q+')
    assert.ok(end)
    assert.equal(!!b.st.transition, two)
    close(b.st.av - end.av, (10000 * (two ? 0.7 : 0.8)) / b.stats(0).spd, 0.006)
  }
})
