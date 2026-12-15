import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { run, rank, weights } from '../server/model.js'
import { validateProfile } from '../shared/schema.js'
const demo = () => structuredClone(presets[0].profile)
test('the localized roster is playable in a 1-cycle smoke pass', () => {
  assert.equal(catalog.characters.length, 99)
  assert.equal(catalog.lightcones.length, 172)
  assert.equal(catalog.relics.length, 64)
  for (const c of catalog.characters) {
    assert.ok(c.name && !/[{}\u4e00-\u9fff]/.test(c.name), c.id)
    const profile = demo()
    profile.team = [makeMember(c.id)]
    profile.battle.cycles = 1
    const r = run(profile)
    assert.ok(r.timeline.length > 0 && Number.isFinite(r.total), c.id)
    assert.equal(r.byMember[0].charId, c.id)
  }
})
test('presets reproduce the same report without mutating the profile', () => {
  for (const { profile } of presets) {
    const saved = JSON.stringify(profile)
    const r = run(profile)
    assert.deepEqual(run(JSON.parse(saved)), r)
    assert.equal(JSON.stringify(profile), saved)
    assert.equal(r.totalAV, 150 + (profile.battle.cycles - 1) * 100)
    assert.equal(r.cycles.length, profile.battle.cycles)
    assert.ok(r.total > 0 && r.dpav > 0)
    for (const subtotal of [r.byMember.map((m) => m.damage), Object.values(r.byType), r.cycles]) {
      assert.ok(Math.abs(subtotal.reduce((a, b) => a + b, 0) - r.total) < 5)
    }
    assert.ok(!/[\u4e00-\u9fff]/.test(JSON.stringify(r)), 'no untranslated content')
    for (const e of r.timeline) assert.ok(e.sp >= 0 && e.sp <= r.maxSP && e.av >= 0 && e.av <= r.totalAV)
  }
})
test('reject invalid input before simulation', () => {
  for (const change of [
    (p) => (p.team = []),
    (p) => p.team.push(p.team[0]),
    (p) => (p.team[1] = p.team[0]),
    (p) => (p.team[0].charId = '9999'),
    (p) => (p.options.beamWidth = 50000),
    (p) => (p.battle.cycles = 0),
    (p) => p.enemy.weak.push(p.enemy.weak[0]),
    (p) => (p.enemy.level = 1e9),
    (p) => (p.enemy.res.Fire = NaN),
    (p) => (p.team[0].statOverrides = { spd: 0 }),
    (p) => (p.team[0].relics.mainStats.body = 'spd'),
    (p) => (p.team[0].lightcone.id = '99999'),
    (p) => (p.team[0].lightcone.superimposition = 6),
    (p) => (p.team[0].relics.set4 = '311'),
    (p) => (p.team[0].policy.sequence = 'Q'),
    (p) => (p.team = [makeMember('8001'), makeMember('8006')]),
    (p) => (p.team = [makeMember('1001'), makeMember('1224')]),
    (p) => (p.team[0].policy.buffTarget = '8002'),
    (p) => (p.team[0].relics.subStats = { constructor: 4 }),
    (p) => (p.team[0].relics.subStats = { critRate: 80 }),
    (p) => (p.version = 2),
    (p) => (p.arbitrary = true),
  ]) {
    const p = demo()
    change(p)
    assert.throws(() => validateProfile(p, catalog), undefined, String(change))
  }
})
test('ranking preserves baseline, sorts ties stably and the winner can be rerun', () => {
  const profile = demo(),
    original = profile.team[0]
  const stronger = { ...original, statOverrides: { atk: 8000 } }
  const r = rank(profile, 0, [stronger, original])
  assert.equal(r.rows.length, 3)
  assert.deepEqual(
    r.rows.map((x) => x.index),
    [0, -1, 1],
  )
  assert.equal(r.rows[2].delta, 0)
  assert.ok(r.rows[0].delta > 0)
  profile.team[0] = stronger
  assert.equal(r.rows[0].total, run(profile).total)
})
test('weights rerun a whole fight and register a real breakpoint', () => {
  const p = demo()
  p.enemy.attacks = 'off' // Isolate the SPD threshold from Cocolia’s Freeze.
  p.team = [makeMember('1105')]
  Object.assign(p.team[0], {
    lightcone: null,
    relics: null,
    statOverrides: { spd: 133 },
    policy: { ...p.team[0].policy, mode: 'basicOnly', ultMode: 'off' },
  })
  p.battle.cycles = 1
  p.enemy.mode = 'locked'
  const r = weights(p, 0)
  const speed = r.rows.find((x) => x.stat === 'spd')
  assert.ok(Math.abs(speed.delta - 100) < 0.1)
})
test('seeded crit sampling converges to the exact expectation for a simple basic', () => {
  const p = demo()
  p.team = [makeMember('1105')]
  const m = p.team[0]
  m.relics = m.lightcone = null
  m.statOverrides = { atk: 1000, critRate: 0.5, critDmg: 2, spd: 100, elementDmg: 0 }
  m.policy.mode = 'basicOnly'
  m.policy.ultMode = 'off'
  p.battle.cycles = 1
  Object.assign(p.enemy, { mode: 'locked', level: 80 })
  p.enemy.res.Physical = 0
  const r = run(p)
  assert.equal(r.total, 900)
  assert.ok(Math.abs(r.critSample.mean - 900) < 30)
  assert.equal(r.critSample.p10, 450)
  assert.equal(r.critSample.p90, 1350)
})
test('ranking is bounded and never swaps heroes implicitly', () => {
  assert.throws(() => rank(demo(), 0, [makeMember('1105')]))
  assert.throws(() => rank(demo(), 0, Array(129).fill(demo().team[0])))
})

test('Jiaoqiu • receipts reconstruct each target’s DoT after per-target vulnerability and resistance', () => {
  const p = demo()
  p.team = [{ ...makeMember('1218'), eidolon: 6 }]
  p.enemy = { ...catalog.enemies.at(-1), count: 3, toughness: 30 }
  p.options.beamWidth = 4
  const report = run(p)
  const ticks = report.timeline.filter((e) => e.action === 'DoT').flatMap((e) => e.hits)
  assert.ok(ticks.length >= 3)
  for (const { damage, factors: f } of ticks) {
    assert.ok(
      Math.abs(
        f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final -
          damage,
      ) < 0.1,
    )
  }
})

test('speed sweep reports the first extra action across a fractional AV breakpoint', () => {
  const profile = demo()
  profile.enemy.attacks = 'off'
  const m = makeMember('1105')
  Object.assign(m, {
    lightcone: null,
    relics: null,
    policy: { ...m.policy, mode: 'basicOnly', ultMode: 'off' },
  })
  profile.team = [m]
  profile.battle.cycles = 1
  profile.enemy.mode = 'locked'
  const variants = [133.3, 133.4, 134].map((spd) => ({ ...m, statOverrides: { spd } }))
  const { rows } = rank(profile, 0, variants)
  const ordered = rows.filter((r) => r.index >= 0).sort((a, b) => a.index - b.index)
  assert.deepEqual(
    ordered.map((r) => [r.speed, r.turns, r.ults]),
    [
      [133.3, 1, 0],
      [133.4, 2, 0],
      [134, 2, 0],
    ],
  )
  assert.equal(rows[0].speed, 133.4)
  assert.ok(Math.abs(ordered[0].total * 2 - ordered[1].total) < 0.2)
})

test('report identifies the real owner of a detonation and translates regular skill names', () => {
  const seele = run(demo()).timeline.find((a) => a.charId === '1102' && a.action === 'E')
  assert.equal(seele.skillName, 'Лезвие в ножнах')
  const dot = run(presets.find((p) => p.profile.team[0].charId === '1005').profile)
  assert.ok(
    dot.timeline.some(
      (a) => a.charId === '1005' && a.hits.some((hit) => hit.charId === '1307' && hit.type === 'dot'),
    ),
  )
  for (const hero of dot.byMember) {
    const hits = dot.timeline.flatMap((a) => a.hits).filter((h) => h.charId === hero.charId)
    const damage = hits.reduce((sum, h) => sum + h.damage, 0)
    assert.ok(Math.abs(hero.damage - damage) < hits.length * 0.051, hero.charId)
  }
})
