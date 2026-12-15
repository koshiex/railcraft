import assert from 'node:assert/strict'
import test from 'node:test'
import { makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { attempt } from '../server/trials.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { close } from '../test-support/battle.js'

const base = presets[0].profile
const solo = {
  ...base,
  team: [
    { ...makeMember('1105'), policy: { ...makeMember('1105').policy, mode: 'basicOnly', ultMode: 'off' } },
  ],
  enemy: { ...base.enemy, count: 3, weak: ['Physical'], mode: 'normal', toughness: 10, maxHp: 5e5, spd: 40 },
  options: { ...base.options, techniques: false },
  battle: { ...base.battle, cycles: 1 },
}

test('public report accounts for overkill and actual contact instead of dividing one single-target hit by three', () => {
  for (const mode of ['normal', 'broken', 'locked']) {
    const r = run({ ...solo, enemy: { ...solo.enemy, mode } })
    assert.equal(r.byTarget.length, 3)
    assert.deepEqual(
      r.byTarget.map((t) => t.damage),
      [r.total, 0, 0],
    )
    assert.deepEqual(
      r.byTarget.map((t) => t.breaks),
      [Number(mode === 'normal'), 0, 0],
    )
    close(r.byTarget[0].hpLeft, solo.enemy.maxHp - r.total)
    assert.equal(r.byTarget[1].hpLeft, solo.enemy.maxHp)
    const first = r.timeline.find((e) => e.action === 'A')
    assert.deepEqual(first.targetBars, [
      mode === 'locked' ? 10 : 0,
      mode === 'broken' ? 0 : 10,
      mode === 'broken' ? 0 : 10,
    ])
    assert.deepEqual(first.targetDamage, [first.damage, 0, 0])
    inspectReport(r)
  }
  const low = run({ ...solo, enemy: { ...solo.enemy, maxHp: 1 } })
  assert.deepEqual(
    low.byTarget.map((t) => t.hpLeft),
    [0, 1, 1],
  )
})

test('each replay attributes the exact aggregate and every turn to individuals, including conditional and true damage', () => {
  for (const ids of [
    [1013, 1003, 1406, 1304],
    [1310, 8005, 1225, 1303],
    [1005, 1307, 1410, 1218],
    [1511, 1505, 1502, 1503],
  ]) {
    const profile = {
      ...solo,
      team: ids.map(makeMember),
      options: { ...solo.options, techniques: true },
      battle: { ...solo.battle, cycles: 4 },
      enemy: {
        ...solo.enemy,
        count: 5,
        spd: 155,
        weak: ['Fire', 'Physical', 'Quantum', 'Thunder', 'Ice'],
        toughness: 35,
      },
    }
    for (const r of [run(profile), attempt({ profile, seed: 77, index: 7 })]) {
      inspectReport(r)
      assert.equal(r.byTarget.length, 5)
      for (const e of r.timeline) {
        assert.equal(e.targetBars.length, 5)
        assert.equal(e.targetBars[0], e.toughness)
        assert.equal(e.targetDamage.length, 5)
        close(
          e.targetDamage.reduce((s, x) => s + x, 0),
          e.damage,
        )
      }
      for (const [i, t] of r.byTarget.entries()) {
        close(
          r.timeline.reduce((s, e) => s + e.targetDamage[i], 0),
          t.damage,
        )
      }
    }
  }
})
