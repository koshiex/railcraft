import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../server/catalog.js'
import { ahaSkill, ahaVolley, hyacineHeal } from '../server/field-checks.js'

test('independent recordings and reported healing are kept separate from absolute damage checks', () => {
  const checks = catalog.fieldChecks
  assert.deepEqual(
    checks.map((x) => x.rows.length),
    [5, 3, 1, 1, 2, 1, 1, 1, 3],
  )
  for (const group of checks)
    for (const r of group.rows) {
      assert.equal(r.actual.length, r.expected.length)
      for (const [i, v] of r.expected.entries())
        assert.ok(Math.abs(r.actual[i] - v) <= r.tolerance, group.title + ' ' + r.label)
    }
})
test('Aha skill, including the actual SP payment, matches a 4.7 clip. Removing her cone changes two counters', () => {
  const withCone = ahaSkill(true)
  const empty = ahaSkill(false)
  assert.deepEqual(withCone, [
    [7, 8],
    [46, 56],
    [11, 21],
    [5, 4, 5],
    [2, 2],
  ])
  assert.deepEqual(empty, [
    [7, 8],
    [46, 46],
    [11, 11],
    [5, 4, 5],
    [2, 2],
  ])
})
test('the conditional share uses one of five hits and only one target of the two-target AoE', () => {
  for (const rank of [0, 6]) {
    const hit = ahaVolley(rank)
    assert.equal(hit.bounces, 5)
    assert.ok(Math.abs(hit.ratio - 0.12) < 1e-8)
    assert.ok(Math.abs(hit.ratio * (3268290 - 867750) - 288064) < 1)
  }
})
test('Hyacine E1S1 refresh matches the reported heal, the unbuffed first cast does not', () => {
  const [entry, refresh] = hyacineHeal()
  assert.equal(Math.round(entry.amount), 1199)
  assert.equal(Math.round(refresh.amount), 1616)
  assert.ok(Math.abs(refresh.hp - 7312.864) < 1e-5)
  assert.ok(Math.abs(refresh.outgoing - 0.735) < 1e-7)
})

test('tap clips give a scale-independent skill split and a separate turn countdown', async () => {
  const { jingSkill, combustion } = await import('../server/field-checks.js')
  const hits = jingSkill()
  assert.deepEqual(
    hits.map((x) => x.dmg),
    [1080, 810, 810],
  )
  // The game floors the per-target numbers, not the cumulative total.
  const fractions = hits.map((x) => x.dmg / 2700)
  assert.deepEqual(fractions, [0.4, 0.3, 0.3])
  assert.deepEqual(
    fractions.map((f) => Math.floor((387937 * f) / 4)),
    [38793, 29095, 29095],
  )
  assert.equal(Math.round(fractions[0] * 387937), 155175)
  for (const n of [0, 1, 2, 3]) {
    const { broken, spd, av } = combustion(n)
    assert.equal(broken, n)
    assert.equal(spd, 70)
    assert.ok(Math.abs(av - (10000 + 1000 * n) / 70) < 1e-9)
  }
})

test('MoC 12.2 footage shows an AV difference and an enemy-paid HP cost after the last armor layer', async () => {
  const { hallRecording } = await import('../server/field-checks.js')
  const { interval, loss } = hallRecording()
  assert.ok(Math.abs(interval - (10000 / 158.4 - 10000 / 174.24)) < 1e-8)
  for (const [fast, slow] of [
    [16, 22],
    [31, 37],
  ])
    assert.ok(Math.abs(slow - fast - interval) < 1)
  assert.deepEqual(loss.slice(0, 6), [0, 0, 0, 0, 0, 0])
  assert.ok(Math.abs(loss[6] - 1550260.7) < 1e-6)
  assert.ok(Math.abs(loss[7] - 155026.07) < 1e-6)
  assert.equal(Math.trunc(loss[7]), 155026)
})

test('12.1.2 single sting in the 3:30 frame: recorded wind total uses the unrounded hits and the 16% differential is a hypothesis', async () => {
  const { windRecording } = await import('../server/field-checks.js')
  const { boss, sides, total } = windRecording()
  assert.equal(Math.floor(boss), 150972)
  assert.deepEqual(sides.map(Math.floor), [120777, 104118, 120777])
  assert.equal(Math.floor(total), 496646)
  assert.equal(Math.floor(boss) + sides.map(Math.floor).reduce((a, b) => a + b, 0), 496644)
  const plain = windRecording(0)
  assert.ok(Math.abs(plain.boss - 1735314 * 0.15 * 0.5) < 1e-6)
  assert.ok(Math.abs(plain.sides[1] - sides[1]) < 1e-6)
  assert.ok(Math.abs(plain.boss * 1.16 - boss) < 1e-6)
  assert.ok(Math.abs(plain.total - 442505.07) < 1e-6)
})
