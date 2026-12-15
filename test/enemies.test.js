import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { randomState } from '../vendor/engine2/random.js'
import { catalog, presets } from '../server/catalog.js'
import { enemyStats } from '../shared/enemies.js'
import { defenseRegion } from '../vendor/engine2/formula.js'
import { run } from '../server/model.js'

// Numeric anchors from the level 95 rows for the ordinary versions,
// not the Complete / Illusion variants. See catalog.enemySources for links.
const rows = {
  1003010: [273812, 158.4, 0.3, 80],
  1004020: [301193, 158.4, 0.3, 100],
  1005010: [520243, 158.4, 0.1, 180],
  1014010: [438100, 158.4, 0.4, 120],
  1022010: [41072, 132, 0.2, 20],
  2004010: [383337, 157.08, 0.3, 150],
  2005010: [438100, 171.6, 0.4, 160],
  2013010: [273812, 132, 0.3, 100],
  2024010: [301193, 151.8, 0.4, 140],
  3024010: [410718, 190.08, 0.4, 160],
  3025010: [1642873, 190.08, 0.4, 60],
  8012010: [41072, 132, 0.2, 20],
  8015020: [355956, 158.4, 0.4, 160],
}
test('every named target starts with level 95 speed and resistance, and has an optional HP estimate', () => {
  assert.equal(Object.keys(catalog.enemySources).length, 13)
  for (const [name, source] of Object.entries(catalog.enemySources)) {
    const enemy = catalog.enemies.find((m) => m.name === name)
    const { maxHp, spd, effectRes } = enemyStats(source, enemy.level)
    assert.deepEqual([maxHp, spd, effectRes, enemy.toughness], rows[source.id], name)
    assert.equal(enemy.maxHp, undefined)
    assert.equal(enemy.spd, spd)
    assert.equal(enemy.effectRes, effectRes)
    assert.match(source.url, /^https:\/\/honkai-star-rail\.fandom\.com\/wiki\//)
  }
  const dummy = catalog.enemies.at(-1)
  assert.equal(dummy.effectRes ?? 0, 0)
  assert.equal(dummy.statusRes, undefined)
  const p = presets[0].profile
  close(run(p).timeline.find((e) => !e.charId).av, 10000 / 158.4)
})
test('enemy level breakpoints use HardLevelGroup, including the first SPD increment at 66', () => {
  const ref = Object.values(catalog.enemySources).find((x) => x.id === '8012010')
  for (const [level, spd, res] of [
    [1, 100, 0.1],
    [50, 100, 0.1],
    [51, 100, 0.104],
    [64, 100, 0.156],
    [65, 100, 0.16],
    [66, 110, 0.164],
    [75, 110, 0.2],
    [77, 110, 0.2],
    [78, 120, 0.2],
    [85, 120, 0.2],
    [86, 132, 0.2],
    [100, 132, 0.2],
    [120, 150, 0.2],
  ]) {
    const r = enemyStats(ref, level)
    assert.equal(r.spd, spd)
    assert.equal(r.effectRes, res)
  }
  assert.equal(enemyStats(ref, 80).maxHp, 20648)
  assert.equal(enemyStats(ref, 95).maxHp, 41072)
  assert.equal(enemyStats(ref, 100).maxHp, 50756)
  assert.equal(enemyStats(ref, 120).maxHp, 203023)
  assert.equal(enemyStats(ref, 111), null)
  assert.equal(enemyStats(ref, 0), null)
})
test('level 120 in group 3 has a further ten points of effect resistance', () => {
  const ref = Object.values(catalog.enemySources).find((x) => x.id === '8012010')
  const hall = enemyStats(ref, 120, true)
  assert.equal(hall.effectRes, 0.3)
  assert.equal(hall.spd, 150)
  assert.equal(hall.maxHp, Math.round(139.5 * 1938.7634))
})
test('base enemy DEF stops at 1200, while a level 120 attacker retains its full level bonus', () => {
  assert.equal(defenseRegion(80, 99), 1000 / (1000 + 1190))
  for (const level of [100, 110, 120]) {
    assert.equal(defenseRegion(80, level), 1000 / (1000 + 1200))
    assert.equal(defenseRegion(80, level, 0.25, 0.25), 1000 / (1000 + 600))
  }
  assert.equal(defenseRegion(120, 100), 1400 / (1400 + 1200))
})
test('Cocolia is immune to Freeze even without incidental effect resistance, but not to Entanglement', () => {
  const { statusRes } = presets[0].profile.enemy
  assert.equal(statusRes.freeze, 1)
  assert.equal(statusRes.imprisonment, 1)
  for (const sampled of [true, false]) {
    const { cast, st } = setup([1104], {
      enemy: { statusRes },
      stats: [{ effectHitRate: 5 }],
      options: { ignoreConditions: false, details: true },
    })
    if (sampled) st.rng = randomState(41, 3)
    const entry = cast('skill')
    if (sampled) assert.equal(entry.checks[0].chance, 0)
    assert.ok(!st.custom[1104].freeze)
  }
  const { cast, st } = setup([1102], {
    enemy: { statusRes, weak: ['Quantum'], allowBreak: true, toughness: 12 },
  })
  st.rng = randomState(5, 6)
  cast('skill')
  assert.equal(st.shared.breakControl.hit.element, 'Quantum')
})
test('resisting a break status preserves the break damage and the unconditional 25% action delay', () => {
  for (const [hero, element, key] of [
    [1104, 'Ice', 'freeze'],
    [1102, 'Quantum', 'entanglement'],
    [1004, 'Imaginary', 'imprisonment'],
  ]) {
    const { cast, st } = setup([hero], {
      enemy: { weak: [element], allowBreak: true, toughness: 15, spd: 100, statusRes: { [key]: 1 } },
      options: { details: true },
    })
    st.rng = randomState(1, 0)
    const e = cast('basic')
    assert.equal(e.checks.find((c) => c.kind.startsWith('Пробитие')).success, false)
    assert.ok(st.byType.break > 0)
    assert.equal(st.enemy.nextAv, 125)
    assert.ok(st.enemy.broken)
    assert.ok(!st.shared.breakControl)
    assert.ok(!st.enemy.debuffs.some((d) => d.key === 'break:prison'))
  }
})
test('a physical weakness break rolls a base 150% Bleed against effect RES only, independent of generic CC resistance', () => {
  const outcomes = new Set()
  for (let i = 0; i < 64; i++) {
    const { cast, st } = setup([1105], {
      stats: [{ effectHitRate: 0 }],
      enemy: { weak: ['Physical'], allowBreak: true, toughness: 15, controlRes: 1, effectRes: 0.4 },
      options: { details: true },
    })
    st.rng = randomState(123, i)
    const e = cast('basic')
    const check = e.checks.find((c) => c.kind.includes('Кровотечение'))
    close(check.chance, 1.5 * 0.6)
    outcomes.add(check.success)
    assert.equal(
      st.enemy.dots.some((d) => d.key === 'break:Physical'),
      check.success,
    )
  }
  assert.equal(outcomes.size, 2)
})
