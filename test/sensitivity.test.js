import test from 'node:test'
import assert from 'node:assert/strict'
import { validateProfile } from '../shared/schema.js'
import { catalog, presets } from '../server/catalog.js'
import { rank, run } from '../server/model.js'
import { parseInventory, projectSpeed } from '../shared/inventory.js'
import { scenarioPlan, resolvePair, evaluateSensitivity, summarize } from '../web/sensitivity.ts'

const template = presets.find((q) => q.name.includes('Обмен снаряжением')).profile
function example(count = 1, trial = 'low') {
  const p = structuredClone(template)
  const data = []
  for (const [i, m] of p.team.entries()) {
    const ids = [
      ['Head', 'HP'],
      ['Hands', 'ATK'],
      ['Body', 'CRIT Rate'],
      ['Feet', 'SPD'],
      ['Planar Sphere', 'ATK'],
      ['Link Rope', 'ATK'],
    ]
    for (const [j, [slot, mainstat]] of ids.entries()) {
      if (i * 6 + j >= count) break
      data.push({
        slot,
        mainstat,
        set_id: j < 4 ? '102' : '309',
        _uid: 'uid-' + i + '-' + j,
        rarity: 5,
        level: 3,
        location: m.charId,
        substats: [
          { key: 'DEF', value: 16 },
          { key: 'HP_', value: 3.4 },
          { key: 'CRIT DMG_', value: 5.1 },
          { key: 'SPD', value: 4 },
        ],
      })
    }
  }
  const inv = projectSpeed(parseInventory({ relics: data }, catalog), trial)
  for (const m of p.team)
    for (const x of inv.items.filter((x) => x.owner === m.charId)) {
      m.relics.items[m.relics.items.findIndex((y) => x.slot === y.slot)] = x
    }
  const member = structuredClone(p.team[0])
  member.lightcone = null
  delete member.coneSource
  p.battle.cycles = 1
  p.options.beamWidth = 1
  validateProfile(p, catalog)
  return { p, member, inv }
}
test('the same item in both builds varies once, including a head on an unchanged teammate', () => {
  const { p, member, inv } = example(7, 'high')
  assert.equal(inv.items.length, 6)
  const before = structuredClone(p)
  const plan = scenarioPlan(p, 0, member, inv, 64)
  assert.equal(plan.variables.length, 6)
  assert.equal(plan.exhaustive, false)
  assert.equal(plan.scenarios.length, 64)
  assert.deepEqual(plan, scenarioPlan(p, 0, member, inv, 64))
  assert.equal(new Set(plan.scenarios.map((x) => x.join('/'))).size, 64)
  const first = resolvePair(p, 0, member, plan, plan.scenarios[0])
  assert.deepEqual(first.profile, p)
  for (const [i, v] of plan.variables.entries()) {
    for (const [j] of v.values.entries())
      assert.ok(
        plan.scenarios.some((row) => row.every((n, k) => n === (i === k ? j : plan.variables[k].current))),
      )
  }
  for (const scenario of plan.scenarios) {
    const { profile, variant } = resolvePair(p, 0, member, plan, scenario)
    const next = validateProfile({ ...profile, team: profile.team.with(0, variant) }, catalog)
    assert.deepEqual(next.team[0].relics, profile.team[0].relics)
  }
  assert.deepEqual(before, p)
})
test('old scanner row numbers require matching item identity and remap when the same head moves', () => {
  const { p, member, inv } = example()
  const moved = structuredClone(inv)
  moved.items[0].id = 'shifted'
  assert.equal(scenarioPlan(p, 0, member, moved, 16).variables.length, 1)
  moved.items[0].id = inv.items[0].id
  moved.items[0].setId = '106'
  assert.equal(scenarioPlan(p, 0, member, moved, 16).variables.length, 0)
})
test('exhaustive product and combat totals agree with direct runs on each side for exclusive items', async () => {
  const { p, member, inv } = example()
  const x = { ...inv.items[0], id: 'spare', owner: null }
  inv.items.push(x)
  inv.speedBounds.rows.push({ ...inv.speedBounds.rows[0], index: 1 })
  member.relics.items[0] = x
  const plan = scenarioPlan(p, 0, member, inv, 16)
  assert.equal(plan.exhaustive, true)
  assert.equal(plan.scenarios.length, 16)
  const jobs = []
  const answers = await evaluateSensitivity(
    p,
    0,
    member,
    plan,
    new AbortController().signal,
    async (input) => {
      jobs.push(input)
      return rank(input.profile, 0, input.variants)
    },
    () => {},
  )
  assert.equal(answers.length, 16)
  for (const row of answers) {
    const { profile, variant } = resolvePair(p, 0, member, plan, row.scenario)
    assert.equal(row.base.total, run(profile).total)
    assert.equal(row.swap.total, run({ ...profile, team: profile.team.with(0, variant) }).total)
  }
  assert.ok(jobs.every((x) => !JSON.stringify(x).includes('speedBounds')))
  assert.ok(jobs.reduce((n, j) => n + j.variants.length + 1, 0) <= 8)
})
test('a lower total can win a race, ties are not an improvement, and samples are never assigned probabilities', () => {
  const a = { total: 42, spentCycles: 1, reachedAt: 170 },
    b = { total: 50, spentCycles: 2, reachedAt: 145 }
  const results = summarize([
    { base: a, swap: b },
    { base: b, swap: a },
    { base: a, swap: a },
  ])
  assert.equal(results.wins, 1)
  assert.equal(results.ties, 1)
  assert.equal(results.losses, 1)
  assert.equal(results.flips, true)
  assert.equal(results.probability, undefined)
})
test('a cancelled comparison cannot start more simulations', async () => {
  const { p, member, inv } = example(24)
  const plan = scenarioPlan(p, 0, member, inv, 256)
  const control = new AbortController()
  let calls = 0
  await assert.rejects(
    evaluateSensitivity(
      p,
      0,
      member,
      plan,
      control.signal,
      async () => {
        calls++
        control.abort()
        return { rows: [] }
      },
      () => {},
    ),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
})
