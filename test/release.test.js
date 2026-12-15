import test from 'node:test'
import assert from 'node:assert/strict'
import { DATA } from '../vendor/engine2/index.js'
const skill = (id) => DATA.characters[String(id).slice(0, 4)].skills.find((s) => s.id === String(id))
test('4.7 • Aha 20% advance, 40% party crit damage and 10 Wishpower cap', () => {
  assert.equal(skill(151103).params[9][4], 0.2)
  assert.equal(skill(151104).params[9][8], 0.4)
  assert.equal(skill(151104).params[9][10], 10)
})
test('4.7 • Ascension parameters and Improv Tour cooldown', () => {
  assert.deepEqual(skill(150129).params[0], [0.15, 10, 1, 8, 0.5])
  assert.equal(skill(150229).params[0][1], 12)
  assert.equal(skill(150529).params[0][3], 480)
  assert.deepEqual(
    DATA.lightcones['23065'].params.map((row) => row[2]),
    [1, 1, 1, 1, 1],
  )
})
