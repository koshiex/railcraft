import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog as c, presets } from '../server/catalog.js'
import { clearNode, run } from '../server/model.js'
import { parseHoYoLab } from '../shared/hoyolab.js'
import { avatar, output } from '../test-support/showcase.js'
import { parseShowcase } from '../shared/showcase.js'
import { identity, validateProfile } from '../shared/schema.js'
import { conflict, floorSettings, comparePairs } from '../web/floor.ts'
import { accountPlan, evaluateAccount, searchDefaults } from '../web/account-search.ts'
import { accountInventory, accountMoves } from '../web/account-inventory.ts'

const ids = ['1102', '1202', '1101', '1301', '1212', '1303', '1304', '1205']
const s = { ...floorSettings(6, c.stages), beamWidth: 1, cycles: 1 }
function snapshot(list = ids) {
  const heroes = list.map((id, i) => {
    const t = avatar(+id, true)
    t.equipment.tid = Number(c.characters.find((x) => x.id === id).member.lightcone.id)
    if (i === 2) {
      t.level = 74
      t.equipment.level = 64
      t.equipment.promotion = 5
    }
    return t
  })
  return parseShowcase(output(...heroes), c)
}
const plan = (file, settings = {}, templates = []) =>
  accountPlan(c, file, templates, s, { ...searchDefaults, ...settings })
const members = ({ left, right }) => [...left.profile.team, ...right.profile.team]
const key = (sides) =>
  sides
    .map((job) =>
      job.profile.team
        .map((t) => t.charId)
        .sort()
        .join(','),
    )
    .join('/')
const combinedKey = ({ left, right }) => key([left, right])
function legal(pair) {
  assert.equal(conflict(pair.left.profile.team, pair.right.profile.team), undefined)
  assert.equal(new Set(members(pair).map((t) => identity(t.charId))).size, 8)
  assert.equal(new Set(members(pair).flatMap((t) => t.relics.items.map((p) => p.id))).size, 48)
  const copies = members(pair)
    .map((t) => t.coneSource?.copyId)
    .filter(Boolean)
  assert.equal(copies.length, new Set(copies).size)
}
test('eight imported builds yield all 70 ordered partitions even with zero presets and no synthetic equipment', () => {
  const file = snapshot()
  file.cones = file.cones.filter((t) => t.owner !== ids[0])
  const before = structuredClone(file)
  const search = plan(file, { gear: 'worn' })
  assert.equal(search.space, 70)
  assert.equal(search.plan.pairs.length, 70)
  assert.equal(search.plan.jobs.length, 140)
  const orientations = new Set(search.plan.pairs.map(combinedKey))
  assert.equal(orientations.size, 70)
  for (const pair of search.plan.pairs) {
    legal(pair)
    assert.ok(orientations.has(key([pair.right, pair.left])))
    assert.deepEqual(accountMoves(members(pair)), [])
  }
  for (const job of search.plan.jobs) {
    const profile = validateProfile(job.profile, c)
    assert.equal(profile.enemy.attacks, 'auto')
    assert.ok(profile.enemy.nextWave)
    for (const t of profile.team) {
      assert.equal(t.eidolon, 5)
      assert.equal(t.skillLevels.talent, 8)
      assert.deepEqual(t.statOverrides, {})
      if (t.charId === ids[0]) assert.equal(t.lightcone, null)
      if (t.charId === ids[2]) {
        assert.equal(t.level, 74)
        assert.equal(t.lightcone.level, 64)
        assert.deepEqual(t.inactiveTraces, [9, 10])
      }
    }
  }
  assert.deepEqual(file, before)
})
test('pins and alternate forms are enforced jointly, excluded heroes do not donate gear', () => {
  const file = snapshot(['1001', '1224', '8001', '8008', ...ids.slice(0, 6)])
  const small = plan(file, { assign: { 1001: 1, 8008: 2 } })
  assert.equal(small.space, 20)
  assert.equal(small.plan.pairs.length, 20)
  for (const pair of small.plan.pairs) {
    legal(pair)
    assert.ok(pair.left.profile.team.some((t) => t.charId === '1001'))
    assert.ok(pair.right.profile.team.some((t) => t.charId === '8008'))
  }
  assert.equal(plan(file, { assign: { 1001: 1, 1224: 2 } }).plan.pairs.length, 0)
  assert.equal(plan(file, { assign: { [ids[1]]: 'skip' } }).plan.pairs.length, 0)
  assert.equal(plan(file, { assign: { 1234: 1 } }).plan.pairs.length, 0)
  const nine = snapshot([...ids, '1002'])
  nine.items = nine.items.filter((t) => t.owner !== ids[0] || t.slot !== 'head')
  assert.equal(plan(nine, { gear: 'borrow', assign: { 1002: 'skip' } }).plan.pairs.length, 0)
})
test('spare gear fills only missing slots and one physical copy cannot fill two holes', () => {
  const file = snapshot()
  const heads = file.items.filter((p) => p.slot === 'head')
  heads[0].owner = null
  heads[0].locked = true
  assert.equal(plan(file, { gear: 'spares' }).plan.pairs.length, 0)
  heads[0].locked = false
  assert.equal(plan(file, { gear: 'worn' }).plan.pairs.length, 0)
  const fill = plan(file, { gear: 'spares' })
  assert.equal(fill.plan.pairs.length, 70)
  const first = fill.plan.pairs[0]
  assert.deepEqual(
    accountMoves(members(first)).map((x) => [x.to, x.from, x.piece?.slot]),
    [[ids[0], null, 'head']],
  )
  file.items = file.items.filter((x) => x.id !== heads[1].id)
  assert.equal(plan(file, { gear: 'spares' }).plan.pairs.length, 0)
  file.items.push({ ...heads[1], owner: '1002' })
  assert.equal(plan(file, { gear: 'spares' }).plan.pairs.length, 0)
  const pair = plan(file, { gear: 'borrow' }).plan.pairs[0]
  legal(pair)
  assert.ok(accountMoves(members(pair)).some((x) => x.from === '1002'))
})
test('unidentified cone rows stay distinct, their actual level and path are respected', () => {
  const file = snapshot()
  file.cones = [
    { id: '23001', level: 64, ascension: 5, owner: null, superimposition: 2, locked: false },
    { id: '23015', owner: null, superimposition: 5, locked: false, ambiguous: true },
    { id: '23001', owner: null, superimposition: 5, locked: true },
    { id: '23003', owner: null, superimposition: 2, locked: false },
  ]
  const search = plan(file)
  const first = search.plan.pairs[0]
  legal(first)
  const both = members(first)
  assert.equal(both.filter((m) => m.lightcone).length, 2)
  assert.equal(both.find((m) => m.charId === '1102').lightcone.level, 64)
  assert.equal(new Set(both.filter((m) => m.lightcone).map((m) => m.coneSource.copyId)).size, 2)
  assert.equal(accountMoves(both).filter((x) => x.cone).length, 2)
  file.configuredCones = { 1212: { id: '23014', superimposition: 2 } }
  assert.equal(members(plan(file).plan.pairs[0]).find((m) => m.charId === '1212').lightcone, null)
})
test('large search is deterministic, bounded, not restricted to presets and respects pinned rare units', () => {
  const file = snapshot(c.characters.map((t) => t.id))
  const opts = { depth: 'quick', assign: { 1002: 1, 8006: 2, 1301: 'skip' } }
  const a = plan(file, opts, presets),
    b = plan(file, opts, presets)
  assert.equal(a.plan.pairs.length > 1, true)
  assert.ok(a.plan.jobs.length <= 24)
  assert.equal(a.space > a.plan.pairs.length, true)
  assert.deepEqual(a.plan.pairs.map(combinedKey), b.plan.pairs.map(combinedKey))
  for (const pair of a.plan.pairs) {
    legal(pair)
    assert.ok(!members(pair).some((t) => t.charId === '1301'))
    assert.ok(pair.left.profile.team.some((t) => t.charId === '1002'))
    assert.ok(pair.right.profile.team.some((t) => t.charId === '8006'))
  }
  assert.ok(
    a.plan.jobs.some((job) =>
      presets.every((p) => p.profile.team.some((t) => !job.profile.team.some((m) => m.charId === t.charId))),
    ),
  )
})
test('the roster explains missing slots without dropping incomplete heroes from the review', () => {
  const file = snapshot()
  file.items = file.items.filter((t) => t.owner !== ids[0])
  const rows = accountInventory(c, file, { ...searchDefaults, gear: 'worn' }).heroes
  assert.equal(rows.length, 8)
  assert.equal(rows.find((t) => t.member.charId === ids[0]).missing.length, 6)
  assert.equal(rows.filter((t) => t.possible).length, 7)
})
test('gear upgrades enter the ranking through real node evaluations, preserve original builds and reuse unchanged fights', async () => {
  const file = snapshot()
  file.cones.find((t) => t.owner === '1102').level = 30
  file.cones.find((t) => t.owner === '1102').ascension = 2
  file.cones.push({ id: '23001', owner: null, superimposition: 5, locked: false, copyId: 'strong' })
  const before = structuredClone(file)
  const options = { depth: 'quick', assign: Object.fromEntries(ids.map((id, i) => [id, i < 4 ? 1 : 2])) }
  const search = plan(file, options)
  const checked = new Set()
  const result = await evaluateAccount(
    search,
    new AbortController().signal,
    async (job) => {
      const id = JSON.stringify(job.profile)
      assert.ok(!checked.has(id))
      checked.add(id)
      return clearNode(validateProfile(job.profile, c))
    },
    () => {},
  )
  assert.equal(search.plan.pairs.length, 1)
  assert.ok(result.rows.length >= 2)
  assert.ok(result.rows.some((r) => members(r).some((t) => t.coneSource?.copyId === 'strong')))
  assert.ok(result.rows.some((r) => members(r).some((t) => t.lightcone?.level === 30)))
  assert.equal(result.jobs, checked.size)
  assert.ok(result.jobs <= result.rows.length + 1)
  for (const [i, row] of result.rows.entries()) {
    legal(row)
    if (i) assert.ok(comparePairs(result.rows[i - 1].score, row.score) <= 0)
  }
  assert.deepEqual(file, before)
})
test('account search stops cleanly before issuing more combat jobs', async () => {
  const ctrl = new AbortController()
  const search = plan(snapshot(), { depth: 'quick' })
  let calls = 0
  await assert.rejects(
    evaluateAccount(
      search,
      ctrl.signal,
      async () => {
        calls++
        ctrl.abort()
        return {}
      },
      () => {},
    ),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
})

const fixedPair = (list) => Object.fromEntries(list.slice(0, 8).map((id, i) => [id, i < 4 ? 1 : 2]))

test('an unequipped Aha signature cannot benefit both sides while a hero borrows it', () => {
  const e = ['1501', '1301', '1002', '1101', '1502', '1303', '1304', '1205', '1511']
  const file = snapshot(e)
  const sig = file.cones.find((t) => t.owner === '1511')
  assert.equal(sig.id, '23065')
  sig.superimposition = 5
  file.cones = file.cones.filter((t) => t.owner !== '1501')
  const pair = (gear) =>
    accountPlan(c, file, [], { ...s, aha: 'S5' }, { ...searchDefaults, gear, assign: fixedPair(e) }).plan
      .pairs[0]
  for (const node of ['left', 'right']) {
    assert.equal(pair('worn')[node].profile.options.aha, 'S5')
    const borrowed = pair('borrow')
    assert.ok(borrowed.left.profile.team.some((t) => t.coneSource?.owner === '1511'))
    assert.equal(borrowed[node].profile.options.aha, 'owned')
  }
})

test('anonymous spare cone keys never collide with a reserved row outside the lending pool', () => {
  const file = snapshot()
  file.cones[0].owner = null
  file.cones[1].copyId = 'rc_copy_1'
  const { plan: p } = plan(file, { assign: fixedPair(ids) })
  assert.equal(p.pairs.length, 1)
  legal(p.pairs[0])
  assert.equal(members(p.pairs[0]).find((t) => t.charId === ids[1]).coneSource.copyId, 'rc_copy_1')
  for (const job of p.jobs) validateProfile(job.profile, c)
})

test('increasing the pool cannot hide every feasible lineup when the top candidates compete for four helmets', () => {
  const partial = ['1003', '1004', '1005', '1008', '1103', '1109', '1112']
  const complete = ['1002', '1013', '1014', '1015', '1102', '1107', '1108', '1201']
  const file = snapshot([...partial, ...complete])
  for (const row of file.characters) {
    delete row.level
    delete row.inactiveTraces
    row.eidolon = 0
    row.skillLevels = { basic: 6, skill: 10, ult: 10, talent: 10 }
  }
  file.cones = file.cones.map(({ owner, id }) => ({ id, owner, locked: false, superimposition: 1 }))
  file.items = file.items.filter(
    (t) => t.slot !== 'head' || !partial.includes(t.owner) || partial.indexOf(t.owner) < 4,
  )
  for (const t of file.items) if (t.slot === 'head' && partial.includes(t.owner)) t.owner = null
  const run = (opts) =>
    accountPlan(c, file, presets, floorSettings(8, c.stages), { ...searchDefaults, ...opts })
  assert.equal(run({ gear: 'worn' }).plan.pairs.length, 70)
  for (const depth of ['quick', 'normal', 'deep']) {
    const { plan: p } = run({ depth })
    assert.ok(p.pairs.length > 0)
    for (const pair of p.pairs) legal(pair)
  }
})

test('a pinned incomplete lineup can share the exact six slot budgets and rejects a one-item deficit', () => {
  const file = snapshot(c.characters.slice(0, 24).map((t) => t.id))
  const pinned = file.characters.slice(0, 8).map((t) => t.charId)
  const assign = fixedPair(pinned)
  for (const p of file.items)
    if (p.slot === 'head' && pinned.includes(p.owner)) {
      p.owner = null
    }
  const searched = plan(file, { assign })
  assert.equal(searched.plan.pairs.length, 1)
  legal(searched.plan.pairs[0])
  file.items.find((t) => !t.owner).locked = true
  assert.equal(plan(file, { assign }).plan.pairs.length, 0)
})

test('one cone shared between two hunters is tried on either, without moving a locked or worn-only copy', () => {
  const order = ['1102', '1002', '1303', '1304', '1212', '1101', '1301', '1205']
  const assign = Object.fromEntries(order.map((id, i) => [id, i < 4 ? 1 : 2]))
  const file = snapshot(order)
  file.cones = file.cones.filter((t) => !order.slice(0, 2).includes(t.owner))
  for (const t of [...file.cones, ...file.items]) t.locked = true
  const shared = { id: '23001', owner: null, superimposition: 5, locked: false, copyId: 'only' }
  file.cones.push(shared)
  function recipients(gear) {
    const search = plan(file, { depth: 'quick', assign, gear })
    const next = search.refine(search.plan.pairs, search.plan) ?? search.plan
    return next.pairs
      .map((row) => {
        legal(row)
        const holders = members(row).filter((t) => t.coneSource?.copyId === 'only')
        assert.equal(holders.length, 1)
        assert.equal(members(row).filter((t) => !t.lightcone).length, 1)
        validateProfile(row.left.profile, c)
        return holders[0].charId
      })
      .sort()
  }
  for (const mode of ['spares', 'borrow']) assert.deepEqual(recipients(mode), ['1002', '1102'])
  shared.owner = '1002'
  for (const mode of ['worn', 'spares']) assert.deepEqual(recipients(mode), ['1002'])
  assert.deepEqual(recipients('borrow'), ['1002', '1102'])
  shared.locked = true
  assert.deepEqual(recipients('borrow'), ['1002'])
})

test('identical spare cones do not crowd out a different model in the short list', () => {
  const file = snapshot()
  for (const t of [...file.items, ...file.cones]) t.locked = true
  Object.assign(
    file.cones.find((x) => x.owner === '1102'),
    { id: '21003', locked: false, superimposition: 5 },
  )
  for (const [copyId, id] of [
    ['one', '21017'],
    ['two', '21017'],
    ['three', '23056'],
  ])
    file.cones.push({ id, copyId, owner: null, locked: false, superimposition: id === '21017' ? 5 : 1 })
  const search = plan(file, { assign: fixedPair(ids) })
  const refined = search.refine(search.plan.pairs, search.plan)
  const tested = refined.pairs.map((row) => members(row).find((t) => t.charId === '1102').lightcone.id)
  assert.deepEqual(tested.sort(), ['21003', '21017', '23056'])
})

test('the shortlist tests complete 4pc, 2+2 and planar bonuses even when an individual slot looks weaker', () => {
  const file = snapshot()
  for (const t of [...file.items, ...file.cones]) t.locked = t.owner !== '1102'
  for (const t of file.items.filter((t) => t.owner === '1102')) {
    const planar = t.slot === 'sphere' || t.slot === 'rope'
    file.items.push({ ...t, id: 'replace_' + t.slot, setId: planar ? '301' : '102', owner: null })
  }
  const search = plan(file, { assign: fixedPair(ids), depth: 'quick' })
  const refined = search.refine(search.plan.pairs, search.plan)
  const outfits = refined.pairs.map((pair) => {
    legal(pair)
    validateProfile(pair.left.profile, c)
    return members(pair)
      .find((t) => t.charId === '1102')
      .relics.items.map((p) => p.setId)
  })
  assert.ok(outfits.some((x) => x.filter((id) => id === '102').length === 4))
  assert.ok(
    outfits.some(
      (x) => x.filter((id) => id === '102').length === 2 && x.filter((id) => id === '108').length === 2,
    ),
  )
  assert.ok(outfits.some((x) => x.filter((id) => id === '301').length === 2))
})
test('a replaced item can pass to a teammate on a later round only when lending is enabled', () => {
  const file = snapshot()
  for (const t of [...file.items, ...file.cones])
    t.locked = t.slot !== 'head' || !['1102', '1202'].includes(t.owner)
  const worn = file.items.find((t) => t.owner === '1102' && t.slot === 'head')
  file.items.push({ ...worn, id: 'spare_hat', owner: null })
  for (const gear of ['spares', 'borrow']) {
    const search = plan(file, { gear, assign: fixedPair(ids) })
    const first = search.refine(search.plan.pairs, search.plan)
    const head = (pair, id) =>
      members(pair)
        .find((t) => t.charId === id)
        .relics.items.find((t) => t.slot === 'head')
    const assigned = first.pairs.find((p) => head(p, '1102').id === 'spare_hat')
    assert.ok(assigned)
    const next = search.refine([assigned], first)
    const chained = next?.pairs.find(
      (p) => head(p, '1102').id === 'spare_hat' && head(p, '1202').id === worn.id,
    )
    assert.equal(!!chained, gear === 'borrow')
    if (chained) {
      legal(chained)
      assert.deepEqual(
        accountMoves(members(chained))
          .map((t) => [t.from, t.to])
          .sort(),
        [
          [null, '1102'],
          ['1102', '1202'],
        ].sort(),
      )
    }
  }
})

test('deep covers all 3150 directed splits of ten fully equipped heroes in 420 node calculations', () => {
  const file = snapshot([...ids, '1002', '1004'])
  const search = plan(file, { depth: 'deep', gear: 'worn' })
  assert.equal(search.space, 3150)
  assert.equal(search.plan.pairs.length, 3150)
  assert.equal(new Set(search.plan.pairs.map(combinedKey)).size, 3150)
  assert.equal(search.plan.jobs.length, 420)
})
test('gear trials include a faster pair at risk even if several surviving formations timed out', () => {
  const file = snapshot()
  for (const t of file.cones) t.locked = t.owner !== '1102'
  file.cones.push({ id: '21003', owner: null, copyId: 'try', superimposition: 5, locked: false })
  const search = plan(file, { depth: 'normal' })
  const ranked = search.plan.pairs.map((row, i) => ({
    ...row,
    score: {
      unsafe: i === 4 ? 1 : 0,
      completed: i === 4 ? 2 : 1,
      cycles: i === 4 ? 2 : null,
      progress: 0.9,
      slowest: 0,
      av: null,
    },
  }))
  const updated = search.refine(ranked, search.plan)
  const extra = updated.pairs.slice(search.plan.pairs.length)
  assert.ok(extra.some((row) => combinedKey(row) === combinedKey(ranked[0])))
  assert.ok(extra.some((row) => combinedKey(row) === combinedKey(ranked[4])))
})

test('leader positioning keeps each build, tries all centre pairs or all orders and reuses node fights', async () => {
  const file = snapshot()
  const before = structuredClone(file)
  for (const [depth, n] of [
    ['quick', 1],
    ['normal', 6],
    ['deep', 24],
  ]) {
    const search = plan(file, { depth, gear: 'worn', assign: fixedPair(ids) })
    const baseline = search.plan.pairs[0]
    const slots = (job) => job.profile.team.map((t) => t.charId)
    const seen = new Set()
    const result = await evaluateAccount(
      search,
      new AbortController().signal,
      async (job) => {
        const k = slots(job).join('-')
        assert.ok(!seen.has(k))
        seen.add(k)
        assert.deepEqual(
          job.profile.team.toSorted((a, b) => a.charId.localeCompare(b.charId)),
          baseline[job.half === 1 ? 'left' : 'right'].profile.team.toSorted((a, b) =>
            a.charId.localeCompare(b.charId),
          ),
        )
        const first = slots(job)[0] === slots(baseline[job.half === 1 ? 'left' : 'right']).at(-1)
        return { spentCycles: first ? 1 : 3, reachedAt: first ? 150 : 350, progress: 1 }
      },
      () => {},
    )
    assert.equal(result.jobs, 2 * n)
    assert.equal(seen.size, result.jobs)
    assert.equal(result.compositions, 1)
    assert.equal(result.rows.length, n * n)
    assert.equal(result.shortlist.length, n * n)
    assert.equal(result.placements, n * n - 1)
    for (const side of ['left', 'right']) {
      const orders = result.rows.map((r) => slots(r[side]))
      assert.equal(new Set(orders.map((o) => o.join())).size, n)
      assert.equal(new Set(orders.map((o) => o.slice(1, 3).sort().join())).size, n === 1 ? 1 : 6)
    }
    const checks = new Set(result.rows)
    for (const row of result.shortlist) {
      assert.ok(checks.delete(row))
      legal(row)
    }
    assert.equal(checks.size, 0)
    assert.equal(result.rows[0].score.cycles, n === 1 ? 6 : 2)
  }
  assert.deepEqual(file, before)
})

test('the stability shortlist includes all leader orders and the unchanged independent compositions', async () => {
  const search = plan(snapshot(), { gear: 'worn' })
  const result = await evaluateAccount(
    search,
    new AbortController().signal,
    async (job) => ({
      spentCycles: 1,
      reachedAt: job.index + 10,
      progress: 1,
    }),
    () => {},
  )
  assert.equal(result.compositions, 70)
  assert.equal(result.jobs, 140 + 3 * 10)
  assert.equal(result.rows.length, 70 + 3 * 35)
  assert.equal(result.shortlist.length, 10 + 3 * 35)
  const counts = new Map()
  const rows = new Set(result.rows)
  for (const r of result.shortlist) {
    assert.ok(rows.delete(r))
    counts.set(combinedKey(r), (counts.get(combinedKey(r)) ?? 0) + 1)
  }
  assert.deepEqual(
    [...counts.values()].sort((a, b) => a - b),
    [1, 1, 1, 1, 1, 1, 1, 36, 36, 36],
  )
})

test('the same eight demo builds redistribute hit energy by seating and avoid the lethal hit on the first node', () => {
  const demo = JSON.parse(readFileSync(new URL('../examples/rc-1.27/demo-8.json', import.meta.url), 'utf8'))
  const file = parseHoYoLab(demo, c)
  const assign = fixedPair(['1310', '1303', '8005', '1301', '1102', '1101', '1106', '1217'])
  const search = accountPlan(c, file, presets, floorSettings(10, c.stages), {
    ...searchDefaults,
    gear: 'worn',
    assign,
  })
  assert.equal(search.plan.pairs.length, 1)
  const base = search.plan.pairs[0]
  const plan = search.arrange([base], search.plan)
  const next = plan.pairs.find(
    ({ left, right }) => left.profile.team.at(-1).charId === '1310' && right.index === base.right.index,
  )
  assert.ok(next)
  assert.equal(next.left.profile.team[0].charId, '1303')
  assert.deepEqual(next.left.profile.team, [...base.left.profile.team.slice(1), base.left.profile.team[0]])
  const before = run(validateProfile(base.left.profile, c))
  const after = run(validateProfile(next.left.profile, c))
  const first = (r) => r.timeline.find((e) => e.incoming).incoming
  assert.equal(first(before).find((h) => h.charId === '1310').regeneration.credited, 10)
  assert.ok(!first(after).some((h) => h.charId === '1310'))
  assert.equal(first(after).find((h) => h.charId === '1301').regeneration.credited, 10)
  assert.equal(before.firstLethal.charId, '1310')
  assert.equal(before.firstLethal.av.toFixed(2), '71.74')
  assert.equal(after.firstLethal, undefined)
  const hit = after.timeline
    .find((e) => e.av === 71.74 && e.incoming)
    .incoming.find((h) => h.charId === '1310')
  assert.equal(Math.round(hit.hpAfter * hit.maxHp), 608)
  assert.equal(after.spentCycles, 2)
})
