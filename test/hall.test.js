import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { catalog, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { validateProfile } from '../shared/schema.js'
import { lineup } from '../shared/formation.js'
import { withWave, waveMatch } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'

function wave(key) {
  return catalog.stages.find((w) => w.key === key)
}
const p = presets[0].profile
test('48 Memory of Chaos 1037 waves give 108 actual targets and support both focuses of every pair', () => {
  assert.equal(catalog.stages.length, 48)
  assert.equal(catalog.stages.flatMap((w) => w.positions).length, 108)
  const original = structuredClone(catalog.stages)
  for (let f = 1; f <= 12; f++)
    for (const half of [1, 2])
      for (const n of [1, 2]) {
        const w = wave([f, half, n].join('.'))
        assert.equal(w.encounter, 5600 + f)
        assert.equal(w.stageId, 30127000 + 10 * f + half)
        for (const focus of w.positions.length === 2 ? [0, 1] : [w.positions.length === 1 ? 0 : 1]) {
          const profile = validateProfile(withWave(p, w, focus), catalog)
          assert.equal(profile.enemy.name, w.positions[focus].foe.name)
          assert.equal(profile.enemy.level, w.level)
          assert.equal(profile.enemy.turbulence, 'echo')
          assert.equal(waveMatch(catalog.stages, profile.enemy)?.stage.key, w.key)
          const r = run(profile)
          inspectReport(r, profile)
          assert.ok(r.warnings.some((t) => t.includes(w.key)))
          assert.ok(r.turbulence)
        }
      }
  assert.deepEqual(catalog.stages, original)
})
test('First wave has a central elite and two independent ordinary soldiers', () => {
  const copy = structuredClone(p)
  copy.enemy.reinforcements = { energy: 5, goal: 12 }
  copy.enemy.maxHp = 1
  copy.enemy.extraVuln = 0.2
  copy.battle.targetDamage = 300
  const w = wave('1.1.1')
  const profile = withWave(copy, w, undefined, false)
  assert.equal(profile.enemy.turbulence, undefined)
  assert.equal(profile.battle.targetDamage, undefined)
  assert.equal(profile.enemy.reinforcements, undefined)
  assert.equal(profile.enemy.extraVuln, 0)
  assert.equal(copy.enemy.extraVuln, 0.2)
  assert.equal(copy.battle.targetDamage, 300)
  assert.deepEqual(profile.team, p.team)
  assert.deepEqual(
    lineup(profile.enemy).map((e) => [e.maxHp, e.spd, e.toughness, e.elite, e.effectRes]),
    [
      [80477, 132, 80, true, 0.272],
      [10462, 91.3, 20, false, 0.172],
      [10462, 91.3, 20, false, 0.172],
    ],
  )
  assert.throws(() => withWave(p, w, 0), /центре/)
  profile.enemy.sides[0].res.Wind = 0.3
  assert.equal(profile.enemy.sides[1].res.Wind, 0)
  assert.equal(w.positions[0].foe.res.Wind, 0)
  assert.equal(waveMatch(catalog.stages, profile.enemy), undefined)
})
test('Floor 12 uses actual opening clocks and armour, one shared HP bar for the linked boss', () => {
  const a = withWave(p, wave('12.1.1')).enemy
  assert.equal(a.maxHp, 4462237)
  assert.equal(a.initialAVRatio, 0.25)
  assert.equal(a.spd, 174.24)
  assert.deepEqual(a.weak, ['Physical', 'Fire', 'Wind'])
  assert.deepEqual(
    a.sides.map((f) => [f.maxHp, f.spd, f.toughness]),
    [[3718531, 190.08, 160]],
  )
  const b = withWave(p, wave('12.2.1'), 1).enemy
  assert.equal(b.maxHp, 4134028)
  assert.equal(b.sides[0].protection, 'praetor')
  assert.equal(b.sides[0].maxHp, 4650782)
  const special = wave('12.2.2')
  const c = withWave(p, special).enemy
  assert.equal(special.positions[0].id, 4014012)
  assert.equal(special.positions[0].phases, 2)
  assert.match(special.notes.join(' '), /общ.*HP/)
  assert.equal(c.protection, 'titan')
  assert.equal(c.boss, true)
  assert.equal(c.toughness, 240)
  assert.equal(c.count, 1)
  assert.equal(c.maxHp, 15502607)
  assert.equal(c.spd, 158.4)
})
test('Non-damage mechanics stay explicit. No implicit switches after altering a wave', () => {
  assert.match(wave('7.2.2').notes.join(' '), /0 AV/)
  assert.equal(wave('7.2.2').positions[1].foe.initialAVRatio, 0)
  assert.match(wave('11.2.1').notes.join(' '), /Ненасытности/)
  assert.match(wave('11.1.2').notes.join(' '), /Зандар/)
  const sam = withWave(p, wave('10.2.2')).enemy
  assert.equal(sam.mode, 'normal')
  assert.equal(sam.behavior, 'sam')
  assert.equal(sam.toughness, 200)
  assert.equal(sam.boss, true)
  assert.equal(waveMatch(catalog.stages, { ...sam, mode: 'locked' }), undefined)
  assert.equal(withWave(p, wave('6.1.2')).enemy.protection, 'shell')
  assert.equal(withWave(p, wave('11.2.2')).enemy.protection, 'embers')
  assert.deepEqual(withWave(p, wave('11.2.2')).enemy.statusRes, {
    freeze: 0.75,
    entanglement: 0.75,
    imprisonment: 0.75,
  })
  const active = catalog.stages
    .flatMap((w) => w.positions)
    .map((f) => f.foe)
    .filter((f) => f.burnImmune)
  assert.ok(active.length)
  assert.deepEqual([...new Set(active.map((f) => f.name))], ['Пылающий странник'])
})
test('CLI applies a wave to stdin and rejects invalid focus or stage', () => {
  const cli = (...args) =>
    spawnSync(process.execPath, ['server/cli.js', '--wave', ...args], {
      input: JSON.stringify(p),
      encoding: 'utf8',
    })
  const r = cli('12.2.1', '1')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), JSON.parse(JSON.stringify(withWave(p, wave('12.2.1'), 1))))
  assert.equal(cli('12.2.1', '3').status, 1)
  assert.equal(cli('11').status, 1)
})
