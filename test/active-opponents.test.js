import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { run, rank, weights } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { validateProfile } from '../shared/schema.js'
import { withWave, withNode, waveMatch } from '../shared/hall.js'
import { hasScriptedAttacks } from '../shared/formation.js'
import { inspectReport } from '../tools/inspect-report.mjs'

test('gear screening distinguishes a second Ultimate paid for by an incoming hit from surviving that hit', () => {
  const p = structuredClone(presets[0].profile)
  p.battle.cycles = 1
  p.options.beamWidth = 1
  p.enemy.incoming = { target: 'first', energy: 15, rawDamage: 5600 }
  const m = p.team[0]
  const variants = ['defPct', 'hpPct', 'energyRegen'].map((rope) => ({
    ...m,
    relics: { ...m.relics, mainStats: { ...m.relics.mainStats, rope } },
  }))
  const result = rank(p, 0, variants)
  for (const row of result.rows) {
    const profile = { ...p, team: p.team.with(0, variants[row.index] ?? m) }
    const details = run(profile)
    const subject = details.byMember[0]
    assert.ok(row.enemyEnergy?.credited > 0)
    assert.deepEqual(row.enemyEnergy, subject.enemyEnergy)
    assert.equal(row.ults, subject.actions.ult)
    assert.equal(row.firstLethal?.av, subject.received.firstLethal)
    assert.deepEqual(row.firstLethal, details.firstLethal)
    assert.equal(row.ults, row.index === 2 ? 2 : 1)
    assert.equal(!row.firstLethal, row.index === 0 || row.index === 1)
  }
  const list = weights(p, 0).rows
  assert.ok(list.length && list.every((row) => row.enemyEnergy?.attacks === 2))
  p.enemy.incoming.energy = 0
  assert.ok(rank(p, 0, variants).rows.every((r) => r.ults === 1))
  delete p.enemy.incoming
  p.enemy.attacks = 'off'
  assert.ok(rank(p, 0, variants).rows.every((r) => !r.enemyEnergy && !r.firstLethal))
})

test('every preset facing a named enemy uses that enemy’s skills, including counter teams', () => {
  const profiles = presets.filter((v) => v.profile.enemy.attackId)
  assert.ok(profiles.length >= 27)
  for (const { name, profile: p } of profiles) {
    assert.equal(p.enemy.incoming, undefined, name)
    assert.equal(p.enemy.attacks, 'auto', name)
    const report = run({ ...p, options: { ...p.options, beamWidth: 1 } })
    const hits = report.timeline.filter((e) => e.incoming?.some((h) => h.regeneration))
    assert.ok(hits.length && hits.every((e) => e.enemyMove?.id), name)
  }
})

test('the starting profile uses Echo of War Cocolia automatically, with a visible real energy impact', () => {
  const p = structuredClone(presets[0].profile)
  assert.equal(p.enemy.attackId, 1005012)
  assert.equal(p.enemy.attacks, 'auto')
  assert.ok(hasScriptedAttacks(p.enemy))
  // Use the actual preset search. A forced greedy policy can reach the
  // same damage despite receiving substantial energy at other times.
  const result = run(p)
  inspectReport(result, p)
  const first = result.timeline.find((e) => e.incoming)
  assert.equal(first.enemyMove.id, 100501201)
  assert.equal(first.position, 0)
  assert.equal(first.actor, p.enemy.name)
  assert.equal(first.skillName, 'Пробирающий до костей холод')
  assert.equal(first.incoming[0].regeneration.base, 10)
  const off = run({ ...p, enemy: { ...p.enemy, attacks: 'off' } })
  assert.ok(!off.timeline.some((e) => e.incoming))
  assert.ok(!off.byMember.some((m) => m.enemyEnergy))
  assert.notEqual(off.total, result.total)
})
test('old exports preserve their former passive behavior, and a manual hit always takes precedence over auto', () => {
  const p = structuredClone(presets[0].profile)
  delete p.enemy.attackId
  delete p.enemy.attacks
  p.options.beamWidth = 1
  assert.ok(!run(p).timeline.some((e) => e.incoming))
  p.enemy.incoming = { target: 'first', energy: 7, hpLoss: 0 }
  const manual = run(p)
  p.enemy.attacks = 'auto'
  p.enemy.attackId = 1005012
  assert.deepEqual(run(p).timeline, manual.timeline)
  p.enemy.attacks = 'off'
  assert.throws(() => validateProfile(p, catalog), /ручной/)
})
test('a named enemy and a passive dummy remain selectable via the public catalog', () => {
  const p = structuredClone(presets[0].profile)
  p.team = [makeMember('1105')]
  p.battle.cycles = 2
  p.enemy = structuredClone(catalog.enemies.find((e) => e.name === 'Рейнджер пустоты'))
  assert.deepEqual(
    run(p)
      .timeline.filter((e) => e.incoming)
      .map((e) => e.enemyMove.energy),
    [10, 5, 10],
  )
  p.enemy = catalog.enemies.find((e) => e.name === 'Манекен')
  assert.ok(!run(p).timeline.some((e) => e.incoming))
})
test('a whole node, a standalone Hall wave and a seed all use the same attack rules', () => {
  const team = structuredClone(presets[0].profile)
  team.options.beamWidth = 1
  const wave = catalog.stages.find((w) => w.key === '9.1.1')
  for (const p of [withWave(team, wave), withNode(team, catalog.stages, '9.1')]) {
    validateProfile(p, catalog)
    assert.equal(waveMatch(catalog.stages, p.enemy).stage.key, '9.1.1')
    assert.equal(p.enemy.attacks, 'auto')
    assert.equal(p.enemy.sides[0].attackGroup, 'hall')
    assert.ok(hasScriptedAttacks(p.enemy))
    const args = { profile: p, seed: 0xcad }
    const stats = trials({ ...args, iterations: 3 })
    assert.equal(stats.baseline, run(p).total)
    assert.ok(stats.lethal)
    assert.ok(stats.enemyEnergy.some((m) => m.credited > 0))
    const trace = attempt({ ...args, index: 1 })
    assert.equal(trace.total, stats.totals[1])
    inspectReport(trace, p)
  }
})
test('the master switch suppresses all active boss hits without removing a stage identity', () => {
  const p = structuredClone(presets[0].profile)
  p.battle.cycles = 6
  p.options.beamWidth = 1
  p.team = [makeMember('1105')]
  for (const key of ['10.2.2', '12.1.2', '12.2.2']) {
    const w = catalog.stages.find((w) => w.key === key)
    const profile = withWave(p, w, 0, false, true)
    assert.ok(
      run(profile).timeline.some((e) => e.incoming),
      key,
    )
    profile.enemy.attacks = 'off'
    assert.equal(hasScriptedAttacks(profile.enemy), false)
    assert.equal(waveMatch(catalog.stages, profile.enemy).stage.key, key)
    assert.ok(!run(profile).timeline.some((e) => e.incoming), key)
  }
})
