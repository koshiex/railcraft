import test from 'node:test'
import assert from 'node:assert/strict'
import { rank, run, prepareRank } from '../server/model.js'
import { catalog, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { partySearch, partyDefaults } from '../web/exchange.ts'
import { inspectReport } from '../tools/inspect-report.mjs'
const p = presets.find((q) => q.name.includes('Обмен снаряжением')).profile
function search(profile = p, overrides = {}, inventory) {
  return partySearch(catalog, profile, { ...partyDefaults(profile), limit: 1024, ...overrides }, inventory)
}
const heads = (team) => team.map((m) => m.relics.items.find((v) => v.slot === 'head').owner)
const source = (team) =>
  heads(team)
    .map((id) => p.team.findIndex((t) => t.charId === id))
    .join('')
const cones = (team) => team.map((m) => p.team.findIndex((t) => t.lightcone.id === m.lightcone.id)).join('')
test('4-way exchange escapes the local optimum and is reproducible from the applied profile', () => {
  const r = search()
  assert.equal(r.truncated, false)
  assert.equal(r.variants.length, 95)
  const teams = r.variants.map((v) => v.team)
  assert.equal(new Set(teams.map((t) => source(t) + cones(t))).size, 95)
  const table = rank(p, 0, teams, 'party')
  assert.equal(table.baseline, 104500.7)
  assert.equal(run(p).totalAV, 250)
  const best = table.rows[0]
  assert.equal(best.total, 115591.4)
  const winner = teams[best.index]
  assert.equal(source(winner), '1032')
  assert.equal(cones(winner), '0132')
  assert.equal(run({ ...p, team: winner }).total, best.total)
  inspectReport(run({ ...p, team: winner }))
  const most = (n) =>
    table.rows.find(
      (q) =>
        q.index >= 0 &&
        teams[q.index].filter(
          (m, j) =>
            m.relics.items[0].id !== p.team[j].relics.items[0].id ||
            m.lightcone.id !== p.team[j].lightcone.id,
        ).length === n,
    ).total
  assert.equal(most(2), 103836.9)
  assert.equal(most(3), 103284.4)
  for (const team of teams) validateProfile({ ...p, team }, catalog)
})
test('partial exchanges pin the rest, exclude cross-path copies, and preserve the actual source ID', () => {
  const { variants } = search(p, { players: [0, 1] })
  assert.equal(variants.length, 3)
  for (const { team } of variants) assert.deepEqual(team.slice(2), p.team.slice(2))
  assert.equal(search(p, { players: [0, 2], slots: [] }).variants.length, 0)
  assert.equal(search(p, { players: [0, 1], slots: [] }).variants.length, 1)
  assert.equal(search(p, { cones: false }).variants.length, 23)
})
test('party ranking rejects invalid full profiles or a hidden change in the team, policies or cone supply', () => {
  const v = search(p, { limit: 1 }).variants[0].team
  assert.equal(prepareRank(p, 0, [v], 'party').variants.length, 1)
  for (const altered of [
    v.slice(1),
    v.toReversed(),
    v.with(0, { ...v[0], eidolon: 5 }),
    v.with(0, { ...v[0], lightcone: v[1].lightcone }),
    v.with(0, { ...v[0], relics: v[1].relics }),
    v.with(0, { ...v[0], policy: { ...v[0].policy, mode: 'auto' } }),
    null,
    {},
  ])
    assert.throws(() => rank(p, 0, [altered], 'party'), { name: 'Error' })
})
test('one extra head has three assignments including the baseline, two real copies have seven', () => {
  const players = [0, 1]
  const inventory = { items: p.team.flatMap((m) => m.relics.items), cones: [] }
  for (const expected of [2, 6]) {
    inventory.items.push({ ...inventory.items[0], id: 'spare' + expected, owner: null })
    const r = search(p, { source: 'inventory', players, cones: false }, inventory)
    assert.equal(r.variants.length, expected)
    for (const v of r.variants)
      assert.equal(new Set(v.team.flatMap((m) => m.relics.items.map((x) => x.id))).size, 24)
  }
})
test('hard 2+2/4+2 requirements retain second choices if first matches would collide', () => {
  const profile = structuredClone(p)
  profile.team[0].relics.items[1].setId = '114'
  const items = profile.team.flatMap((m) => m.relics.items)
  items.push({ ...items[0], id: 'second', setId: '114', owner: '1003' })
  items.push({ ...items[0], id: 'third', setId: '102', owner: '1206' })
  const inv = { items, cones: [] }
  const filters = {
    source: 'inventory',
    players: [0, 1],
    taken: true,
    cones: false,
    sets: [
      ['102', '114', '309'],
      ['102', '102', '309'],
    ],
  }
  const result = search(profile, filters, inv)
  assert.ok(result.variants.length > 0)
  for (const { team } of result.variants) {
    assert.equal(team[0].relics.items[0].setId, '114')
    assert.equal(team[1].relics.items[0].setId, '102')
    assert.notEqual(team[0].relics.items[0].id, team[1].relics.items[0].id)
  }
  assert.equal(search(profile, { ...filters, taken: false }, inv).variants.length, 0)
})

test('the shortlist keeps the best complete assignments across two slots, including ties', async () => {
  const { scorePiece } = await import('../web/scan.ts')
  const { hero } = await import('../web/domain.ts')
  const players = [0, 1, 2]
  const quality = ['crit', 'speed', 'def']
  const points = (piece, i) => scorePiece(piece, catalog, hero(catalog, p.team[i].charId).element, quality[i])
  const score = (team) =>
    players.reduce((n, i) => n + points(team[i].relics.items[0], i) + points(team[i].relics.items[1], i), 0)
  const perm = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ]
  const expected = []
  for (const a of perm)
    for (const b of perm) {
      if (a === perm[0] && b === a) continue
      expected.push(
        players.reduce(
          (n, i) => n + points(p.team[a[i]].relics.items[0], i) + points(p.team[b[i]].relics.items[1], i),
          0,
        ),
      )
    }
  expected.sort((a, b) => b - a)
  for (const limit of [1, 2, 7, 34, 35, 36]) {
    const r = search(p, { players, slots: ['head', 'hands'], quality, limit, cones: false })
    assert.equal(r.variants.length, Math.min(limit, 35))
    assert.equal(r.truncated, limit < 35)
    for (const [i, v] of r.variants.entries()) assert.ok(Math.abs(score(v.team) - expected[i]) < 1e-8)
  }
})
test('a locked cone never moves by default, and inventories account for the unselected heroes before the search', () => {
  const profile = structuredClone(p)
  profile.team[0].coneSource.locked = true
  const inventory = {
    items: profile.team.flatMap((m) => m.relics.items),
    cones: profile.team.map((m) => m.coneSource),
  }
  const opt = { source: 'inventory', players: [0, 1], slots: [] }
  assert.equal(search(profile, opt, inventory).variants.length, 0)
  assert.equal(search(profile, { ...opt, locked: true }, inventory).variants.length, 1)
  inventory.cones.shift()
  assert.equal(search(profile, { ...opt, locked: true }, inventory).variants.length, 0)
  const alt = search(profile, { source: 'inventory', players: [0, 1], taken: true, cones: false }, inventory)
  assert.equal(alt.variants.length, 1)
  assert.equal(source(alt.variants[0].team), '1023')
})
test('a template without individual pieces cannot donate equipment it does not have', () => {
  const profile = { ...p, team: p.team.with(0, { ...p.team[0], relics: null }) }
  assert.equal(search(profile, { players: [0, 1], cones: false }).variants.length, 0)
  assert.equal(search(profile, { players: [0, 1], slots: [] }).variants.length, 1)
})

test('a missing reserved cone cannot be lent indirectly through two different teammates', () => {
  const inventory = {
    items: p.team.flatMap((m) => m.relics.items),
    cones: p.team.slice(1).map((m) => m.coneSource),
  }
  const result = search(p, { players: [2, 3], source: 'inventory', slots: [] }, inventory)
  assert.equal(result.variants.length, 0)
})
test('equal combat cones are assigned with as few physical swaps as possible', () => {
  const profile = structuredClone(p)
  const third = { ...profile.team[2], charId: '1206', lightcone: { id: '20007', superimposition: 1 } }
  third.coneSource = { ...third.lightcone, locked: false, owner: '1206' }
  profile.team[2] = third
  profile.team[1].lightcone = { ...profile.team[0].lightcone }
  profile.team[1].coneSource = { ...profile.team[0].coneSource, owner: '1002', level: 70, ascension: 6 }
  const result = search(profile, { players: [0, 1, 2], slots: [] })
  const team = result.variants.find((v) => v.team[0].lightcone.id === '20007').team
  assert.deepEqual(team[1].coneSource, profile.team[1].coneSource)
})

test('after another export a projected level and locks are refreshed, even on fixed heroes', () => {
  const base = structuredClone(p)
  base.team[0].coneSource = { ...base.team[0].coneSource, level: 70, ascension: 6 }
  const inventory = {
    items: base.team.flatMap((m) => m.relics.items),
    cones: structuredClone(base.team.map((m) => m.coneSource)),
  }
  inventory.cones[0].level = 75
  const exchange = (players) => search(base, { players, source: 'inventory', slots: [] }, inventory)
  const first = exchange([0, 1]).variants[0]
  assert.equal(first.team[1].coneSource.level, 75)
  assert.equal(
    run({ ...base, team: first.team }).total,
    rank(base, 0, [first.team], 'party').rows.find((r) => r.index === 0).total,
  )
  inventory.cones[0].locked = true
  const next = exchange([2, 3]).variants[0]
  assert.equal(next.team[0].coneSource.locked, true)
  assert.equal(next.team[0].coneSource.level, 75)
  assert.equal(search({ ...base, team: next.team }, { players: [0, 1], slots: [] }).variants.length, 0)
  assert.equal(base.team[0].coneSource.locked, false)
})

test('a new lock on a fixed teammate survives a different pair exchanging gear', () => {
  const inventory = { items: structuredClone(p.team.flatMap((m) => m.relics.items)), cones: [] }
  inventory.items[0].locked = true
  const updated = search(p, { source: 'inventory', players: [2, 3], cones: false, taken: true }, inventory)
  const team = updated.variants[0].team
  assert.equal(team[0].relics.items[0].locked, true)
  assert.equal(p.team[0].relics.items[0].locked, false)
  assert.equal(search({ ...p, team }, { players: [0, 1], cones: false }).variants.length, 0)
})

test('the exchange survives two upgraded projected copies and refuses a promotion downgrade', () => {
  const base = structuredClone(p)
  const arrows = { id: '20000', superimposition: 1 }
  const item = (level, ascension = 6) => ({
    ...arrows,
    locked: false,
    owner: null,
    ...(level < 80 ? { level, ascension } : {}),
  })
  for (const [i, m] of base.team.slice(0, 2).entries()) {
    m.lightcone = arrows
    m.coneSource = i ? item(60, 5) : item(75)
  }
  const swap = (rows) =>
    search(
      base,
      { players: [2, 3], source: 'inventory', slots: [] },
      {
        items: base.team.flatMap((m) => m.relics.items),
        cones: [...rows, ...base.team.slice(2).map((m) => m.coneSource)],
      },
    )
  for (const rows of [
    [item(80), item(70)],
    [item(70), item(80)],
  ]) {
    const result = swap(rows)
    assert.ok(result.variants.length > 0, result.error)
    assert.deepEqual(
      result.variants[0].team.slice(0, 2).map((m) => m.coneSource.level ?? 80),
      [80, 70],
    )
  }
  assert.equal(swap([item(60, 4), item(80)]).variants.length, 0)
})
