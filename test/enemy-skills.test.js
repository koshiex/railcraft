import assert from 'node:assert/strict'
import test from 'node:test'
import { attackStrength, effectHitRate, skillInfo } from '../shared/attacks.js'
import { foeSchema, profileSchema } from '../shared/schema.js'
import { presets } from '../server/catalog.js'

// Separate anchors for ordinary enemies (HardLevelGroup 1) and MoC (3).
test('enemy attack strength uses the correct difficulty and level, including different base attack', () => {
  const cocolia = { level: 95, attackId: 1005012 }
  assert.equal(attackStrength(cocolia), 718.01703)
  assert.equal(attackStrength({ ...cocolia, attackGroup: 'hall' }), 625.5117)
  assert.equal(attackStrength({ level: 95, attackId: 8015020 }), 598.347525)
  assert.equal(attackStrength({ level: 1, attackId: 1022010 }), 11.52)
  assert.equal(attackStrength({ level: 80, attackId: 1022010 }), 552.320784)
  assert.equal(attackStrength({ level: 90, attackId: 3024020, attackGroup: 'hall' }), 610.105752)
  assert.equal(attackStrength({ level: 120, attackId: 1022010, attackGroup: 'hall' }), 897.829308)
  assert.equal(attackStrength({ level: 120, attackId: 1022010 }), 1082.5487064)
  assert.equal(attackStrength({ level: 110, attackId: 1022010 }), 927.8988912)
  assert.equal(attackStrength({ level: 95, scriptAttack: 938.125 }), 938.125)
  assert.equal(effectHitRate(50), 0)
  assert.equal(effectHitRate(95), 0.36)
  assert.equal(effectHitRate(120, 'hall'), 0.5)
  assert.equal(effectHitRate(120), 0.56)
})
test('a skill has its own base energy independent of damage multipliers and animation hit count', () => {
  assert.equal(skillInfo(801201001).energy, 10)
  assert.equal(skillInfo(801201002).energy, 5)
  assert.equal(skillInfo(102201001).energy, 15)
  assert.equal(skillInfo(101201002).energy, 0)
  assert.equal(skillInfo(100203003).energy, 12)
})
test('profile parser accepts known enemy AI keys only and keeps attack policy separate from toughness', () => {
  const p = structuredClone(presets[0].profile)
  p.enemy = { ...p.enemy, attackId: 1022010, attacks: 'auto', mode: 'locked', attackGroup: 'hall' }
  assert.deepEqual(profileSchema.parse(p), p)
  for (const bad of [
    { attackId: 9987654 },
    { attackId: '1022010' },
    { attackGroup: 3 },
    { attacks: 'always' },
  ])
    assert.ok(!profileSchema.safeParse({ ...p, enemy: { ...p.enemy, ...bad } }).success)
  assert.ok(!foeSchema.safeParse(p.enemy).success)
  const old = structuredClone(p)
  delete old.enemy.attackId
  delete old.enemy.attacks
  delete old.enemy.attackGroup
  assert.deepEqual(profileSchema.parse(old), old)
})
