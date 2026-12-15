import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInventory } from '../shared/inventory.js'
import { withNode } from '../shared/hall.js'
import { parseShowcase } from '../shared/showcase.js'
import { validateProfile } from '../shared/schema.js'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { DATA, OVERRIDES, createEngine, simulate } from '../vendor/engine2/index.js'
import { configuration, preview, run, rank } from '../server/model.js'
import { output, avatar } from '../test-support/showcase.js'
import { fromInventory, lcName } from '../web/domain.ts'
import { availableCones, coneVariants, upgradeVariants } from '../web/loadouts.ts'

const base = { id: '23001', superimposition: 2 }
const profile = (cone) => ({ ...presets[0].profile, team: [{ ...makeMember('1102'), lightcone: cone }] })
const projected = { source: 'inventory', rank: 1, rarity: 0, maxLevel: true }

test('In the Night per-level base stats preserve both sides of each ascension in panel and combat', () => {
  const empty = preview(profile(null), 0)
  const rows = [
    [1, 0, 48, 26.4, 21],
    [20, 0, 184.8, 101.64, 80.85],
    [20, 1, 242.4, 133.32, 106.05],
    [70, 6, 986.4, 542.52, 431.55],
    [80, 6, 1058.4, 582.12, 463.05],
  ]
  const results = []
  for (const [level, ascension, hp, atk, def] of rows) {
    const p = profile({ ...base, level, ascension })
    const stats = preview(p, 0)
    for (const [key, n] of Object.entries({ hp, atk, def })) {
      const delta = stats.sources[key].base - empty.sources[key].base
      assert.ok(Math.abs(delta - n) < 1e-6, key + ' ' + level + ' ' + ascension + ' ' + delta + ' vs ' + n)
    }
    const fight = run(p)
    assert.equal(fight.panels[0].atk, stats.panel.atk)
    results.push(fight.total)
  }
  assert.deepEqual(
    results,
    results.toSorted((a, b) => a - b),
  )
  assert.equal(new Set(results).size, rows.length)
  assert.equal(results.at(-1), run(profile(base)).total)
})
test('reject impossible or ambiguous promotion states, preserve legacy full level', () => {
  for (const extra of [
    { level: 0 },
    { level: 81 },
    { level: 20 },
    { level: 1, ascension: 1 },
    { level: 59, ascension: 6 },
    { level: 70, ascension: 4 },
    { level: 80, ascension: 0 },
    { ascension: 1 },
    { level: null },
  ]) {
    assert.throws(() => validateProfile(profile({ ...base, ...extra }), catalog))
  }
  assert.deepEqual(validateProfile(profile({ ...base, level: 35 }), catalog).team[0].lightcone, {
    ...base,
    level: 35,
    ascension: 2,
  })
  assert.deepEqual(
    validateProfile(profile({ ...base, level: 80, ascension: 6 }), catalog).team[0].lightcone,
    base,
  )
})
test('Enka promotion and scanner ascension both retain the actual cone, excluding ambiguous Kel-Z rows', () => {
  const cone = { ...base, level: 20, ascension: 0 }
  const wire = avatar()
  wire.equipment = { tid: 23001, level: 20, rank: 2 }
  const scan = parseInventory(
    {
      relics: [],
      light_cones: [
        { ...cone, location: '1102' },
        { ...base, level: 20 },
        base,
        { ...base, level: 19, ascension: 1 },
      ],
    },
    catalog,
  )
  const enka = parseShowcase(output(wire), catalog)
  for (const inventory of [scan, enka]) {
    assert.equal(inventory.cones.length, 1)
    const m = fromInventory(inventory, catalog, makeMember('1102'))
    assert.deepEqual(m.lightcone, cone)
    assert.match(lcName(catalog, m), /20\/20/)
  }
  wire.equipment.promotion = 1
  const member = fromInventory(parseShowcase(output(wire), catalog), catalog, makeMember('1102'))
  assert.equal(member.lightcone.ascension, 1)
  const p = profile(member.lightcone)
  const upgrades = upgradeVariants(catalog, p.team[0], 'next')
  const toMax = upgrades.find((v) => v.label.includes('80/80'))
  assert.deepEqual(toMax.m.lightcone, base)
  assert.equal(upgrades.find((v) => v.m.lightcone.superimposition === 3).m.lightcone.level, 20)
  assert.equal(rank(p, 0, [toMax.m]).rows.find((r) => r.index === 0).total, run(profile(base)).total)
})
test('reserve a matching copy by rank and exact growth, with a fallback for a projected ally', () => {
  const low = { ...base, level: 20, ascension: 0 }
  const high = { ...base, level: 20, ascension: 1 }
  const rows = [low, high, high].map((l) => ({ ...l, owner: null, locked: false }))
  const p = profile(low)
  const choices = (maxLevel = false) => coneVariants(catalog, p, 0, { ...projected, maxLevel }, rows)
  assert.deepEqual(
    choices().map((v) => v.m.lightcone),
    [high],
  )
  assert.match(choices()[0].label, /20\/30/)
  assert.deepEqual(
    choices(true).map((v) => v.m.lightcone),
    [base],
  )
  assert.match(choices(true)[0].label, /80/)
  p.team.push({ ...makeMember('1002'), lightcone: low })
  assert.deepEqual(availableCones(p, 0, rows), rows.slice(1))
  rows[2].owner = '1002'
  p.team[1].lightcone = base
  assert.deepEqual(availableCones(p, 0, rows), rows.slice(0, 2))
})

test('In the Night on a non-Hunt hero adds only level-scaled base HP, ATK and DEF', () => {
  const p = profile(null)
  const m = (p.team[0] = makeMember('1009'))
  m.lightcone = null
  const empty = preview(p, 0)
  for (const [level, ascension, hp, atk, def] of [
    [1, 0, 48, 26.4, 21],
    [80, 6, 1058.4, 582.12, 463.05],
  ]) {
    m.lightcone = { ...base, level, ascension }
    const stats = preview(p, 0)
    assert.equal(stats.panel.critRate, empty.panel.critRate)
    for (const [key, n] of Object.entries({ hp, atk, def })) {
      const delta = stats.sources[key].base - empty.sources[key].base
      assert.ok(Math.abs(delta - n) < 1e-6)
    }
    assert.equal(run(p).panels[0].atk, stats.panel.atk)
    assert.match(run(p).warnings.join(' '), /другого Пути/)
  }
})
test('Off-Path cone matches the same hero with only the base HP, ATK and DEF added through both waves', () => {
  // Control: no cone at all. Increase the level 80 hero's base directly so
  // that party buffs, flat bonuses and all percentage multipliers agree.
  for (const weapon of catalog.lightcones) {
    const id = weapon.id
    const charId = weapon.path === 'Rogue' ? '1009' : '1102'
    const p = withNode(profile(null), catalog.stages, '1.1')
    p.team = [{ ...makeMember(charId), lightcone: null }]
    p.enemy.maxHp = 1
    p.enemy.sides = p.enemy.sides?.map((f) => ({ ...f, maxHp: 1 }))
    p.battle.cycles = 2
    const ch = DATA.characters[charId]
    const base = { ...ch.base }
    for (const field of ['hp', 'atk', 'def']) base[field] += DATA.lightcones[id].base[field]
    const engine = createEngine(
      { ...DATA, characters: { ...DATA.characters, [charId]: { ...ch, base } } },
      OVERRIDES,
    )
    const before = engine.simulate(configuration(p))
    assert.ok(before.transition, id)
    p.team[0].lightcone = { id, superimposition: 5 }
    const after = simulate(configuration(p))
    assert.deepEqual(after.timeline, before.timeline, id)
    assert.equal(after.total, before.total, id)
  }
})
