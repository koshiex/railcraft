import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { hookApi } from '../vendor/engine2/sim.js'

const enemy = { maxHp: 1, reinforcements: { energy: 10 } }
const api = (b, i = 0) => hookApi(b.st, b.ctx, i)

test('Physical Trailblazer E1 refunds one extra 10 per Ultimate, E6 stacks the Talent but not the break-only DEF', () => {
  for (const id of [8001, 8002]) {
    const b = setup([id], {
      gear: [{ eidolon: 6 }],
      stats: [{ energyRegen: 0.25 }],
      enemy: { ...enemy, count: 3 },
    })
    const a = api(b)
    b.cast('ult')
    assert.equal(a.unit.energy, (5 + 30 + 10) * 1.25)
    assert.equal(a.getBuff('physical:resolve')?.stacks, 2)
    assert.ok(!a.getBuff('physical:guard'))
    b.cast('ult')
    assert.equal(a.unit.energy, (5 + 30 + 10) * 1.25)
  }
})
test('Dan Heng E4 advances by a full interval only for his own ultimate', () => {
  const b = setup([1002, 1105], { gear: [{ eidolon: 4 }], enemy })
  b.cast('ult', 1)
  b.cast('basic')
  assert.equal(api(b).unit.nextAv, 100)
  b.cast('ult')
  assert.equal(api(b).unit.nextAv, 0)
  b.act()
  assert.equal(api(b).unit.turns, 1)
})
test('Arlan heals for 20 percent of his own Max HP only when at or below 30 percent after his HP spend', () => {
  const b = setup([1008, 1105], { enemy })
  const c = api(b).custom
  c.hpRatio = 0.45
  b.cast('skill')
  close(c.hpRatio, 0.5)
  c.hpRatio = 0.3
  b.cast('basic', 1)
  close(c.hpRatio, 0.3)
  b.cast('basic')
  close(c.hpRatio, 0.5)
  b.cast('basic')
  close(c.hpRatio, 0.5)
})
test('Tingyun E2 grants Benediction to the killer, affected by ERR and limited to once per turn', () => {
  const b = setup([8002, 1202], {
    stats: [{ energyRegen: 0.1, spd: 140 }],
    gear: [{}, { eidolon: 2 }],
    enemy: { ...enemy, count: 3 },
    policy: [{ mode: 'basicOnly' }],
  })
  b.cast('skill', 1)
  const a = api(b)
  b.cast('ult')
  close(a.unit.energy, (5 + 30 + 5) * 1.1)
  b.cast('basic')
  close(a.unit.energy, (5 + 30 + 5 + 20 + 10) * 1.1)
  b.act('A')
  close(a.unit.energy, (5 + 30 + 5 + 20 + 10 + 20 + 10 + 5) * 1.1)
})
// https://hsr.keqingmains.com/hanya/ (A4)
test('Burden refunds exactly one point when the target dies except on applying Skill or an ordinary trigger', () => {
  const b = setup([8001, 1215], {
    enemy: { ...enemy, maxHp: 100000 },
    sp: 2,
    stats: [{ atk: 1000 }, { atk: 1000 }],
  })
  const h = api(b, 1)
  b.cast('skill', 1)
  assert.equal(b.st.sp, 1)
  b.cast('basic')
  assert.equal(b.st.sp, 3)
  assert.equal(h.custom.remaining, 1)
  b.ctx.enemyCfg.maxHp = b.st.enemy.damage + 1
  b.cast('skill')
  assert.equal(b.st.sp, 3)
  assert.equal(h.custom.remaining, 0)
  b.ctx.enemyCfg.maxHp = 1
  b.cast('skill', 1)
  assert.equal(b.st.sp, 2)
  assert.equal(h.custom.remaining, 0)
  const x = setup([8001, 1215], { enemy: { ...enemy, maxHp: 3 }, sp: 2, stats: [{}, { atk: 1 }] })
  x.cast('skill', 1)
  x.cast('basic')
  assert.equal(x.st.sp, 3)
  assert.equal(api(x, 1).custom.remaining, 0)
})
test('Hanya E1 advances her own action once per turn after the buffed ally defeats multiple foes', () => {
  const b = setup([8002, 1215], { enemy: { ...enemy, count: 3 }, gear: [{}, { eidolon: 1 }] })
  const h = api(b, 1)
  b.cast('ult', 1)
  b.cast('ult', 0)
  close(h.unit.nextAv, 85)
  b.cast('skill', 0)
  close(h.unit.nextAv, 85)
})
test('Yanqing E6 extends Soulsteel Sync and ultimate buffs on any defeat', () => {
  const b = setup([1209, 1105], { enemy: { ...enemy, maxHp: 100000 }, gear: [{ eidolon: 6 }] })
  b.cast('skill')
  b.cast('ult')
  api(b).custom.freeze = true
  b.ctx.enemyCfg.maxHp = b.st.enemy.damage + 1
  b.cast('basic', 1)
  for (const key of ['rate', 'cd', 'err', 'res', 'q', 'qcd'])
    assert.equal(api(b).getBuff('yan:' + key)?.remaining, 2, key)
  assert.ok(!api(b).custom.freeze)
})
// https://www.hoyolab.com/article/29189322
test('Standoff kill gains one Pocket Trickshot, breaking and defeating gains two with one E2 SP refund', () => {
  for (const allowBreak of [false, true]) {
    const b = setup([1315], {
      sp: 2,
      gear: [{ eidolon: 2 }],
      enemy: { ...enemy, allowBreak, toughness: 15, weak: ['Physical'] },
    })
    b.act()
    assert.equal(api(b).custom.pocket, allowBreak ? 3 : 2)
    assert.equal(api(b).unit.energy, allowBreak ? 60 : 50)
    assert.equal(b.st.sp, 2)
    assert.ok(!api(b).getBuff('boothill:duel', 'enemy'))
  }
  const x = setup([1315, 1105], { enemy })
  x.cast('skill')
  x.cast('basic', 1)
  assert.equal(api(x).custom.pocket, 1)
  assert.equal(api(x).unit.energy, 10)
})
test('Firefly E2 allows one immediate action on an enhanced kill even without a break', () => {
  for (const allowBreak of [false, true]) {
    const b = setup([1310], {
      gear: [{ eidolon: 2 }],
      enemy: { ...enemy, allowBreak, toughness: 15, count: 3 },
    })
    b.cast('ult')
    b.act('E+')
    assert.equal(api(b).unit.nextAv, b.st.av)
    b.act('E+')
    assert.equal(api(b).unit.turns, 1)
    assert.ok(api(b).unit.nextAv > b.st.av)
  }
})
test('Phainon E1 remembers team defeats before the Territory and accelerates the timer to at most 84 percent', () => {
  const b = setup([1408, 8002], { gear: [{ eidolon: 1 }], enemy: { ...enemy, count: 3 } })
  const a = api(b)
  b.cast('ult', 1)
  b.cast('ult', 0)
  const timer = b.st.timers.find((t) => t.id === 'phainon:khaslana')
  const k = a.member.panel._base.spd * 7
  close(timer.spd, 0.705 * k)
  for (let i = 0; i < 5; i++) b.cast('ult', 1)
  close(timer.spd, 0.84 * k)
  assert.ok(a.getBuff('ph:weak', 'enemy'))
})
test('Ashveil resets his conditional vulnerability on the new target but keeps his field', () => {
  const b = setup([1504, 1105], { gear: [{ eidolon: 6 }], enemy: { ...enemy, maxHp: 100000 } })
  const a = api(b)
  b.st.enemy.damage = 60000
  b.st.enemy.tracked = 60000
  b.cast('basic')
  close(a.getBuff('ash:e1').value, 0.36)
  b.ctx.enemyCfg.maxHp = b.st.enemy.damage + 1
  b.cast('basic', 1)
  close(a.getBuff('ash:e1').value, 0.24)
  assert.ok(a.getBuff('ash:res', 'enemy'))
  assert.ok(a.getBuff('ash:bait', 'enemy'))
})
test('Silver Wolf LV.999 E6 grants Absolute Weakness to replacements', () => {
  const b = setup([1506, 1105], { gear: [{ eidolon: 6 }], enemy })
  b.cast('basic', 1)
  assert.equal(api(b).getBuff('sw999:weak:Thunder', 'enemy')?.value, 1)
  close(api(b).getBuff('sw999:res:Fire', 'enemy')?.value, 0.2)
})
