import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalHit, critRegion } from '../vendor/engine2/formula.js'

// https://www.prydwen.gg/star-rail/guides/damage-formula — Lv.50, displayed stats rounded in game.
for (const [name, scalingValue, multiplier, dmgBonus, res, broken, displayed] of [
  ['Tingyun / neutral', 1062, 0.6, 0.358, 0.2, false, 312],
  ['Tingyun / broken', 1062, 0.6, 0.358, 0.2, true, 346],
  // The calculated 389 in the guide is 390 on the actual damage_4.webp screenshot.
  ['Tingyun / weak', 1062, 0.6, 0.358, 0, false, 390],
  ['Qingque', 1432, 0.7, 0.436, 0.2, false, 518],
  ['Qingque / weak', 1432, 0.7, 0.436, 0, false, 648],
])
  test('Prydwen ' + name, () => {
    const { damage } = normalHit({
      scalingValue,
      multiplier,
      dmgBonus,
      res,
      broken,
      attackerLevel: 50,
      targetLevel: 50,
      toughnessDR: 0.1,
    })
    assert.ok(Math.abs(damage - displayed) <= 1, String(damage))
  })
test('critical chance never exceeds 100% or drops below zero', () => {
  assert.equal(critRegion(1.2, 1.5), 2.5)
  assert.equal(critRegion(-0.2, 1.5), 1)
})
