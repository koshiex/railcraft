import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog, presets } from '../server/catalog.js'
import { foeSchema, validateProfile } from '../shared/schema.js'
import { attackInfo, attackStrength } from '../shared/attacks.js'
import { plans } from '../shared/enemy-plans.js'
import { opponentProfile } from '../shared/opponent-profile.js'
import { changeEnemy } from '../shared/formation.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { enemyStats } from '../shared/enemies.js'

test('each independent action preset supplies a complete selectable opponent. No guesses on intermediate custom levels', () => {
  for (const key of Object.keys(plans)) {
    const attackId = Number(key)
    for (const level of [1, 80, 95, 100, 120]) {
      const draft = { attackId, level, spd: 500, name: 'Черновик', bars: 7, initialAVRatio: 2 }
      const result = opponentProfile(draft)
      assert.deepEqual(foeSchema.parse(result), result, key)
      assert.equal(result.attackId, attackId)
      assert.ok(result.spd > 0 && result.maxHp > 0)
      assert.equal(result.bars, attackId === 3025010 ? 3 : undefined)
      assert.equal(draft.name, 'Черновик')
      assert.equal(opponentProfile({ attackId, level: 115 }), null)
    }
  }
  assert.equal(opponentProfile({ level: 80 }), null)
  assert.equal(opponentProfile({ attackId: 42, level: 80 }), null)
})
test('all ordinary catalog templates reproduce speed, resistance, HP and bar size at level 95', () => {
  for (const e of catalog.enemies.filter((e) => e.attackId)) {
    const p = opponentProfile(e)
    const source = catalog.enemySources[e.name]
    assert.equal(p.maxHp, enemyStats(source, 95).maxHp, e.name)
    assert.equal(p.spd, e.spd, e.name)
    assert.equal(p.effectRes, e.effectRes, e.name)
    assert.equal(p.toughness, e.toughness, e.name)
    assert.deepEqual(p.res, e.res, e.name)
    assert.deepEqual(p.weak.toSorted(), e.weak.toSorted(), e.name)
    assert.equal(p.controlRes, e.controlRes, e.name)
    assert.deepEqual(p.statusRes, e.statusRes, e.name)
  }
})
test('the chosen template overrides stale phase and armor metadata, never the edited team, group or battle mode', () => {
  const p = structuredClone(presets[0].profile)
  const old = {
    ...p.enemy,
    protection: 'embers',
    nextPhase: 'embers',
    copies: true,
    bars: 3,
    attackId: 5013010,
    level: 95,
    attackGroup: 'hall',
  }
  const next = changeEnemy(old, 0, opponentProfile(old))
  assert.equal(next.attackId, 5013010)
  assert.equal(next.spd, 174.24)
  assert.equal(next.initialAVRatio, 0.25)
  assert.equal(next.toughness, 120)
  assert.equal(next.nextPhase, undefined)
  assert.equal(next.protection, undefined)
  assert.equal(next.copies, undefined)
  assert.equal(next.attackGroup, 'hall')
  assert.equal(attackStrength(next), 625.5117)
  assert.equal(next.attacks, 'auto')
  const fight = validateProfile({ ...p, enemy: next }, catalog)
  const r = run(fight)
  inspectReport(r, fight)
  assert.equal(r.timeline.find((e) => e.enemyMove).enemyMove.id, 501301001)
})
test('a zero first interval survives loading Lighthouse and applying its full profile', () => {
  const base = opponentProfile({ level: 82, attackId: 8033020, attackGroup: 'hall' })
  assert.equal(base.initialAVRatio, 0)
  const p = structuredClone(presets[0].profile)
  p.enemy = changeEnemy(p.enemy, 0, base)
  const r = run(p)
  assert.equal(r.timeline.find((e) => e.enemyMove?.attackId === 8033020).av, 0)
  inspectReport(r, p)
})
test('the first scheduled hit follows the level-65 and level-66 speed rows in both difficulties', () => {
  for (const attackGroup of [undefined, 'hall']) {
    for (const [level, spd, av] of [
      [65, 100, 100],
      [66, 110, 90.91],
    ]) {
      const enemy = opponentProfile({ level, attackGroup, attackId: 8012010 })
      assert.equal(enemy.spd, spd)
      const p = structuredClone(presets[1].profile)
      p.enemy = { ...changeEnemy(p.enemy, 0, enemy), mode: 'locked' }
      const r = run(p)
      const first = r.timeline.find((e) => e.incoming)
      assert.equal(first.av, av)
      assert.equal(first.incoming[0].regeneration.base, 10)
    }
  }
})
test('the weekly and story variants have independent attack strength, delay and first turn IDs', () => {
  const weekly = opponentProfile({ level: 80, attackId: 8015021 })
  const story = opponentProfile({ level: 80, attackId: 8015020 })
  assert.equal(story.initialAVRatio, 0.5)
  assert.equal(weekly.initialAVRatio, undefined)
  assert.equal(attackStrength(weekly), 552.320784)
  assert.equal(attackStrength(story), 460.26732)
  assert.equal(story.maxHp, weekly.maxHp)
  assert.equal(attackInfo(8012202).hpBase, 139.5)
})
