import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { run, rank } from '../server/model.js'
import { relicBonuses } from '../vendor/engine2/effects.js'
import { validateProfile } from '../shared/schema.js'

const demo = () => structuredClone(presets[0].profile)
test('2+2 is a legal manual set and never activates either 4-piece bonus', () => {
  const p = demo()
  const m = p.team[0]
  const relics = { ...m.relics, set4: null, set2: '307', pair: ['102', '109'] }
  p.team = [{ ...m, relics }]
  assert.deepEqual(validateProfile(p, catalog).team[0].relics, relics)
  assert.deepEqual(
    relicBonuses(relics)
      .map((x) => x.id + ':' + x.pieces)
      .sort(),
    ['102:2', '109:2', '307:2'],
  )
  const withPair = run(p)
  const plain = { ...m, relics: { ...m.relics, set4: null, set2: '307' } }
  const base = run({ ...p, team: [plain] })
  const muscle = run({ ...p, team: [{ ...plain, relics: { ...plain.relics, set4: '102' } }] })
  // 2pc Musketeer adds ATK, 2pc Band adds Lightning damage (irrelevant here).
  assert.equal(withPair.panels[0].atk, muscle.panels[0].atk)
  assert.ok(withPair.panels[0].atk > base.panels[0].atk)
  assert.equal(withPair.panels[0].spd, base.panels[0].spd)
  assert.ok(withPair.panels[0].spd < muscle.panels[0].spd)
  assert.equal(rank(p, 0, [plain]).rows.find((x) => x.index === 0).total, base.total)
})
test('reject ambiguous, repeated or non-cavern 2+2 selections', () => {
  for (const [set4, pair] of [
    ['110', ['102', '109']],
    [null, ['102', '102']],
    [null, ['307', '109']],
    [null, ['109']],
    [null, ['102', '299']],
  ]) {
    const p = demo()
    Object.assign(p.team[0].relics, { set4, pair })
    assert.throws(() => validateProfile(p, catalog))
  }
})
import { setVariants, coneVariants, coneNote, upgradeVariants } from '../web/loadouts.ts'

test('next upgrades change one thing per candidate and yield the same total as applying that change', () => {
  const p = demo()
  const m = p.team[0]
  m.skillLevels = { basic: 5, skill: 8, ult: 10, talent: 9 }
  m.inactiveTraces = [1, 8]
  m.eidolon = 2
  const original = structuredClone(m)
  const choices = upgradeVariants(catalog, m, 'next')
  assert.equal(choices.length, 7)
  assert.deepEqual(m, original)
  assert.deepEqual(
    choices.filter((x) => x.m.inactiveTraces.length === 1).map((x) => x.m.inactiveTraces),
    [[8], [1]],
  )
  assert.ok(choices.find((x) => x.m.eidolon === 3).note.includes('Навык +2'))
  assert.ok(choices.some((x) => x.m.lightcone.superimposition === 2))
  assert.equal(choices.find((x) => x.m.skillLevels.skill === 9).label, 'Навык · 8 → 9')
  const ranked = rank(
    p,
    0,
    choices.map((x) => x.m),
  )
  for (const [index, { m: member }] of choices.entries()) {
    assert.equal(Object.keys(m).filter((k) => JSON.stringify(member[k]) !== JSON.stringify(m[k])).length, 1)
    const apply = run({ ...p, team: p.team.with(0, member) })
    assert.equal(ranked.rows.find((x) => x.index === index).total, apply.total)
  }
})
test('full upgrade ladder includes intermediate levels, respects caps and ignores a missing cone', () => {
  const m = demo().team[0]
  assert.deepEqual(upgradeVariants(catalog, { ...m, eidolon: 6, lightcone: null }, 'next'), [])
  assert.deepEqual(
    upgradeVariants(catalog, { ...m, eidolon: 6, lightcone: { ...m.lightcone, superimposition: 5 } }, 'all'),
    [],
  )
  const choices = upgradeVariants(
    catalog,
    { ...m, skillLevels: { basic: 1, skill: 1, ult: 1, talent: 1 } },
    'all',
  )
  assert.equal(choices.length, 6 + 4 + 5 + 3 * 9)
  assert.equal(new Set(choices.map((x) => x.label)).size, choices.length)
  assert.equal(new Set(choices.map((x) => JSON.stringify(x.m))).size, choices.length)
  for (const { m } of choices) assert.doesNotThrow(() => validateProfile({ ...demo(), team: [m] }, catalog))
})

test('Top Gear explores single, mixed and planar changes without duplicate combinations, even for pairs', () => {
  const profile = demo()
  const m = profile.team[0]
  const single = setVariants(catalog, m, 'cavern')
  const mix = setVariants(catalog, m, 'split')
  const planar = setVariants(catalog, m, 'planar')
  const all = setVariants(catalog, m, 'both')
  assert.equal(single.length, 33)
  assert.equal(mix.length, (34 * 33) / 2)
  assert.equal(new Set(mix.map((v) => v.m.relics.pair.toSorted().join(':'))).size, mix.length)
  assert.equal(planar.length, 29)
  assert.equal(all.length, 34 * 30 - 1)
  for (const { m: v } of [...single, ...mix, ...planar, ...all]) {
    assert.deepEqual(v.relics.mainStats, m.relics.mainStats)
    assert.deepEqual(v.relics.subStats, m.relics.subStats)
    assert.doesNotThrow(() => validateProfile({ ...profile, team: [v] }, catalog))
  }
  const pair = mix[0].m
  assert.equal(setVariants(catalog, pair, 'split').length, mix.length - 1)
  assert.equal(setVariants(catalog, pair, 'cavern').length, 34)
  assert.deepEqual(setVariants(catalog, pair, 'planar')[0].m.relics.pair, pair.relics.pair)
  assert.equal(setVariants(catalog, { ...m, relics: null }, 'cavern').length, 0)
  assert.equal(setVariants(catalog, m, 'both', { cavern: ['101', '105'], planar: ['301'] }).length, 2)
})

test('cone simulations respect simultaneous equipment, real ranks and duplicate inventory rows', () => {
  const p = demo()
  const m = p.team[0]
  const lc = (id, superimposition, owner = null, locked = false) => ({ id, superimposition, owner, locked })
  const cones = [
    lc('20003', 5),
    lc('20003', 5),
    lc('20003', 2),
    lc('20004', 3),
    lc(m.lightcone.id, 1),
    lc('23010', 3, '1204'),
    lc('23017', 2),
  ]
  const catalogOptions = { source: 'catalog', rank: 5, rarity: 5 }
  const all = coneVariants(catalog, p, 0, catalogOptions, [])
  assert.ok(all.length > 2)
  assert.ok(all.every((v) => v.m.lightcone.superimposition === 5 && v.label.includes('5★')))
  assert.ok(all.some((v) => v.m.lightcone.id === m.lightcone.id))
  const inventoryOptions = { source: 'inventory', rank: 1, rarity: 0 }
  const sample = catalog.lightcones
    .filter(
      (x) => x.path === catalog.characters.find((x) => x.id === m.charId).path && x.id !== m.lightcone.id,
    )
    .slice(0, 3)
  const [a, b, c] = sample.map((x) => x.id)
  const owned = [
    lc(a, 1),
    lc(a, 1),
    lc(a, 3),
    lc(b, 1, '1204'),
    lc(c, 4, null, true),
    lc(m.lightcone.id, 1),
    ...cones.filter((x) => x.id === '23017'),
  ]
  const results = () => coneVariants(catalog, p, 0, inventoryOptions, owned).map((v) => v.m.lightcone)
  assert.deepEqual(results(), [
    { id: a, superimposition: 1 },
    { id: a, superimposition: 3 },
  ])
  p.team[1].lightcone = { id: a, superimposition: 3 }
  assert.deepEqual(results(), [{ id: a, superimposition: 1 }])
  inventoryOptions.borrow = true
  inventoryOptions.locked = true
  assert.deepEqual(results(), [
    { id: a, superimposition: 1 },
    { id: b, superimposition: 1 },
    { id: c, superimposition: 4 },
  ])
  for (const l of catalog.lightcones) assert.ok(coneNote(l, m.charId).length >= 10)
})
