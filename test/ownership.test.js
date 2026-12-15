import test from 'node:test'
import assert from 'node:assert/strict'
import { makeMember, catalog, presets } from '../server/catalog.js'
import { parseInventory } from '../shared/inventory.js'
import { validateProfile } from '../shared/schema.js'
import { parseShowcase } from '../shared/showcase.js'
import { avatar, output } from '../test-support/showcase.js'
import { fromInventory } from '../web/domain.ts'
import * as choices from '../web/loadouts.ts'
import * as scan from '../web/scan.ts'

const opt = { source: 'inventory', rank: 1, rarity: 0 }
const empty = { ...opt, borrow: false, locked: false }
const arrows = { id: '20000', superimposition: 1 }
const row = (location, lock = false) => ({ ...arrows, level: 80, location, lock })
const scanner = (...light_cones) => parseInventory({ relics: [], light_cones }, catalog)
function demo() {
  const a = avatar(1002),
    b = avatar(1102)
  a.equipment = { tid: 24001, level: 80, promotion: 6, rank: 1 }
  delete b.equipment
  b.relicList[0].tid = 61091
  const inv = parseShowcase(output(a, b), catalog)
  const p = structuredClone(presets[0].profile)
  p.team = ['1002', '1102'].map((id) => fromInventory(inv, catalog, makeMember(id)))
  validateProfile(p, catalog)
  return { a, b, p, inv }
}

test('a free cone assigned to an ally is reserved before any locked or borrowed copy, in either order', () => {
  const { p } = demo()
  p.team[1].lightcone = arrows
  for (const second of [row('1206'), row('', true), row('1206', true)]) {
    for (const pair of [
      [second, row('')],
      [row(''), second],
    ]) {
      const inv = scanner(...pair)
      assert.equal(choices.coneVariants(catalog, p, 0, empty, inv.cones).length, 0)
      assert.equal(
        choices.coneVariants(catalog, p, 0, { ...opt, borrow: true, locked: true }, inv.cones).length,
        1,
      )
    }
  }
})
test('ambiguous and wrong-path cone rows never become free even if unlocked', () => {
  const { p } = demo()
  for (const inv of [scanner(row('1202')), scanner(row('1102'), row('1102'))]) {
    if (inv.cones.length > 1) assert.ok(inv.cones.every((l) => l.owner === null && l.ambiguous))
    else assert.equal(inv.cones[0].owner, '1202')
    assert.deepEqual(choices.coneVariants(catalog, p, 0, empty, inv.cones), [])
    assert.equal(choices.coneVariants(catalog, p, 0, { ...opt, borrow: true }, inv.cones).length, 1)
    assert.equal(fromInventory(inv, catalog, p.team[1]).lightcone, null)
  }
})
test('equipping a file loadout checks the cone used by another ally and permits a real duplicate', () => {
  const { p, inv } = demo()
  p.team[1].lightcone = p.team[0].lightcone
  p.team[0].lightcone = null
  const check = () => scan.fileEquipment(catalog, p, 0, inv)
  assert.equal(check().coneBusy, true)
  assert.equal(check().member, undefined)
  assert.equal(check().withoutCone.lightcone, null)
  inv.cones.push({ ...inv.cones[0], owner: null })
  assert.equal(check().coneBusy, false)
  assert.equal(check().member.lightcone.id, '24001')
})
test('a new showcase may swap two heads, never lend the one that is still reserved in the team', () => {
  const { a, b, p } = demo()
  ;[a.relicList[0], b.relicList[0]] = [b.relicList[0], a.relicList[0]]
  const newer = parseShowcase(output(a, b), catalog)
  const free = { ...scan.defaults, taken: true }
  const r = scan.scanCandidates(catalog, p, 1, newer.items, free, [])
  assert.equal(r.total, 1)
  assert.equal(r.variants.length, 0)
  assert.equal(scan.fileEquipment(catalog, p, 1, newer).member, undefined)
  newer.items.push({
    ...newer.items.find((x) => x.slot === 'head' && x.setId === '108'),
    id: 'real_copy',
    owner: null,
  })
  const withCopy = scan.scanCandidates(catalog, p, 1, newer.items, free, [])
  assert.equal(withCopy.total, 2)
  assert.equal(withCopy.variants.length, 1)
  assert.equal(withCopy.variants[0].m.relics.items[0].id, 'real_copy')
  validateProfile({ ...p, team: [p.team[0], withCopy.variants[0].m] }, catalog)
})
test('repeated exports with reordered IDs, exchanged substat order and a missing item', () => {
  const { p, inv } = demo()
  const newer = structuredClone(inv)
  const [a, b] = newer.items.filter((x) => x.slot === 'head')
  ;[a.id, b.id] = [b.id, a.id]
  a.subStats = Object.fromEntries(Object.entries(a.subStats).reverse())
  const pinned = inv.items.slice(0, 6).map((x) => x.slot)
  const get = () => scan.scanCandidates(catalog, p, 1, newer.items, { ...scan.defaults, pinned }, [])
  assert.equal(get().total, 1)
  assert.equal(get().variants.length, 0)
  assert.equal(
    scan.fileEquipment(catalog, p, 1, newer).member.relics.items[0].id,
    p.team[1].relics.items[0].id,
  )
  newer.items.splice(newer.items.indexOf(a), 1)
  assert.deepEqual(get().conflicts, ['1002'])
  assert.equal(get().variants.length, 0)
  assert.equal(scan.fileEquipment(catalog, p, 1, newer).member, undefined)
})
test('an identical outfit never takes the only alternative, but equal stats with other ids and cone swaps survive', () => {
  const { p, inv } = demo()
  const o = { ...scan.defaults, quality: 'equipped', limit: 1 }
  const get = (extras = []) => scan.scanCandidates(catalog, p, 0, inv.items, o, extras)
  assert.equal(get().variants.length, 0)
  assert.equal(get().total, 1)
  assert.equal(get().truncated, false)
  const swap = { m: { ...p.team[0], lightcone: arrows }, label: 'Arrows' }
  const result = get([swap])
  assert.equal(result.variants.length, 1)
  assert.equal(result.variants[0].m.lightcone.id, '20000')
  inv.items.push({ ...inv.items[0], id: 'also_same', owner: null })
  assert.equal(get().total, 2)
  assert.equal(get().variants.length, 1)
  assert.equal(get().variants[0].m.relics.items[0].id, 'also_same')
  assert.equal(get().truncated, false)
})

test('a physical cone, including a projected 70/80 or a borrowed copy, cannot be reused after applying it', () => {
  for (const borrow of [true, false])
    for (const reverse of [true, false]) {
      let { p } = demo()
      const valid = borrow ? row('1206') : { ...row(''), level: 70, ascension: 6 }
      const choicesInFile = [row('', true), valid]
      const inv = scanner(...(reverse ? choicesInFile.reverse() : choicesInFile))
      const available = (slot, locked = false) =>
        choices.coneVariants(catalog, p, slot, { ...opt, borrow, locked, maxLevel: !borrow }, inv.cones)
      const first = available(1)
      assert.equal(first.length, 1)
      p = validateProfile({ ...p, team: p.team.with(1, first[0].m) }, catalog)
      assert.equal(available(0).length, 0)
      assert.equal(available(0, true).length, 1)
      inv.cones.reverse()
      assert.equal(available(0).length, 0)
      inv.cones.push({ ...inv.cones.find((x) => !x.locked) })
      assert.equal(available(0).length, 1)
    }
})
test('a new ID for the same pair of heads does not bypass lock and ownership checks', () => {
  for (const extra of [
    { owner: null, locked: true },
    { owner: '1206', locked: false },
  ]) {
    const { p, inv } = demo()
    const free = { ...inv.items[0], id: 'free_1', setId: '114', locked: false, owner: null }
    const limited = { ...free, id: 'other_1', ...extra }
    inv.items.push(free, limited)
    const find = (i) =>
      scan
        .scanCandidates(catalog, p, i, inv.items, scan.defaults, [])
        .variants.filter((v) => v.m.relics.items.some((x) => x.setId === '114'))
    p.team[1] = structuredClone(find(1)[0].m)
    assert.equal(find(0).length, 0)
    ;[free.id, limited.id] = [limited.id, free.id]
    assert.equal(find(0).length, 0)
  }
})
test('combined inventory search excludes a missing current cone while retaining a legal replacement', () => {
  const { p, inv } = demo()
  p.team[1].lightcone = p.team[0].lightcone
  inv.items.push({ ...inv.items[0], id: 'free_copy', setId: '114', locked: false, owner: null })
  const o = { ...scan.defaults, cones: true, taken: true }
  const get = () =>
    scan.scanCandidates(
      catalog,
      p,
      0,
      inv.items,
      o,
      choices.coneVariants(catalog, p, 0, { ...opt, borrow: true }, inv.cones),
      inv.cones,
    )
  assert.equal(get().variants.length, 0)
  assert.equal(get().currentAvailable, false)
  inv.cones.push({ ...arrows, owner: null, locked: false })
  assert.equal(get().variants.length, 2)
  assert.ok(get().variants.every((v) => v.m.lightcone.id === arrows.id))
  inv.cones.push({ ...inv.cones[0], owner: null })
  assert.equal(get().currentAvailable, true)
  assert.equal(get().variants.length, 3)
})

test('a reimported projected cone binds to the usable physical copy at its new level', () => {
  const { p, inv } = demo()
  const source = { ...arrows, owner: null, level: 70, ascension: 6, locked: false }
  p.team[1].lightcone = arrows
  p.team[1].coneSource = source
  const owned = [
    { ...arrows, owner: null, locked: true },
    { ...source, level: 75 },
  ]
  const items = [...inv.items, { ...inv.items[0], id: 'free_head', owner: null, locked: false }]
  const result = scan.scanCandidates(
    catalog,
    p,
    1,
    items,
    { ...scan.defaults, cones: true, maxLevel: true },
    [],
    owned,
  )
  const chosen = result.variants[0].m
  assert.equal(chosen.coneSource.level, 75)
  const team = validateProfile({ ...p, team: p.team.with(1, chosen) }, catalog)
  assert.deepEqual(choices.coneVariants(catalog, team, 0, { ...empty, maxLevel: true }, owned), [])
})
test('restoring file equipment selects an actual spare and cannot pick a reserved or locked foreign copy', () => {
  const { p, inv } = demo()
  p.team[1].lightcone = p.team[0].lightcone
  p.team[1].coneSource = p.team[0].coneSource
  p.team[0].lightcone = null
  const spare = { ...inv.cones[0], locked: true, owner: null }
  inv.cones.push(spare)
  assert.equal(scan.fileEquipment(catalog, p, 0, inv).member, undefined)
  spare.locked = false
  const restored = scan.fileEquipment(catalog, p, 0, inv).member
  assert.deepEqual(restored.coneSource, spare)
})

test('using a level-80 projection preserves the free second copy regardless of scanner order', () => {
  const { p } = demo()
  const physical = { ...arrows, owner: '1102', level: 70, ascension: 6, locked: false }
  p.team[1].coneSource = physical
  p.team[1].lightcone = { ...arrows, level: 70, ascension: 6 }
  const spare = { ...arrows, owner: null, locked: false }
  const opt = { ...empty, maxLevel: true }
  for (const list of [
    [physical, spare],
    [spare, physical],
  ]) {
    const enhanced = choices.coneVariants(catalog, p, 1, opt, list)[0].m
    assert.deepEqual(enhanced.coneSource, physical)
    const next = validateProfile({ ...p, team: p.team.with(1, enhanced) }, catalog)
    assert.equal(choices.coneVariants(catalog, next, 0, opt, list).length, 1)
  }
})

test('Scanner distinguishes repeated rows, conflicting assignments and separate copies of one cone', () => {
  const one = { ...row('1002'), _uid: 'light_cone_1' }
  const two = { ...row('1102'), _uid: 'light_cone_2' }
  const inv = scanner(one, one, two, { ...row(''), _uid: 'invalid copy' })
  assert.equal(inv.cones.length, 2)
  assert.deepEqual(
    inv.cones.map((x) => x.copyId),
    [one._uid, two._uid],
  )
  assert.match(inv.warnings.join(' '), /Повторный номер конуса/)
  for (const rows of [
    [one, { ...one, location: '' }],
    [{ ...one, location: '' }, one],
  ]) {
    const bad = scanner(...rows)
    assert.equal(bad.cones.length, 0, 'Ambiguous duplicate must not create a free copy')
    assert.match(bad.warnings.join(' '), /противоречив/)
  }
  const { p } = demo()
  for (const [i, m] of p.team.entries()) {
    m.lightcone = arrows
    m.coneSource = inv.cones[i]
  }
  assert.doesNotThrow(() => validateProfile(p, catalog))
  p.team[1].coneSource = inv.cones[0]
  assert.throws(() => validateProfile(p, catalog), /копия конуса/)
})
test('Distinct copies with identical growth keep their identity regardless of inventory order', () => {
  const { p } = demo()
  const inv = scanner(...['A', 'B'].map((_uid) => ({ ...row(''), _uid })))
  p.team[1].lightcone = arrows
  p.team[1].coneSource = inv.cones[1]
  for (const list of [inv.cones, inv.cones.toReversed()]) {
    assert.equal(choices.availableCones(p, 0, list)[0].copyId, 'A')
  }
})
test('Off-Path equipment retains its owner, needs permission to borrow and preserves the physical source', () => {
  const a = avatar(1102)
  a.equipment = { tid: 23019, level: 70, promotion: 6, rank: 4 }
  const inv = parseShowcase(output(a), catalog)
  const m = fromInventory(inv, catalog, makeMember('1102'))
  assert.equal(inv.cones[0].owner, '1102')
  assert.equal(m.lightcone.id, '23019')
  assert.equal(m.lightcone.level, 70)
  assert.equal(m.coneSource, inv.cones[0])
  assert.match(inv.warnings.join(' '), /базовые характеристики/)
  assert.equal(choices.canWear(inv.cones[0], '1009', {}), false)
  assert.equal(choices.canWear(inv.cones[0], '1009', { borrow: true }), true)
  assert.equal(
    choices.upgradeVariants(catalog, m, 'all').filter((v) => v.label.includes('Наложение')).length,
    0,
  )
  assert.ok(choices.upgradeVariants(catalog, m, 'all').some((v) => v.label.includes('Уровень конуса')))
})

test('a rescan can insert a free row at a retained ally’s old number without breaking ranking', () => {
  const { p } = demo()
  const old = [row('1002'), { ...row('1102'), id: '23001' }]
  const read = (rows) => scanner(...rows.map((x, i) => ({ ...x, _uid: 'light_cone_' + (i + 1) }))).cones
  const originals = read(old)
  p.team.forEach((m, i) => {
    m.lightcone = { id: old[i].id, superimposition: 1 }
    m.coneSource = originals[i]
  })
  const stock = read([{ ...row(''), id: '20007' }, ...old])
  const initial = structuredClone(stock)
  for (const slot of [0, 1]) {
    const v = choices.coneVariants(catalog, p, slot, empty, stock).find((v) => v.m.lightcone.id === '20007')
    assert.ok(v)
    assert.ok(v.m.coneSource.copyId)
    const next = validateProfile({ ...p, team: p.team.with(slot, v.m) }, catalog)
    assert.equal(
      choices.coneVariants(catalog, next, 1 - slot, empty, stock).some((x) => x.m.lightcone.id === '20007'),
      false,
    )
  }
  assert.deepEqual(stock, initial)
})

test('reservation finds the whole matching of projected and physical cones independently of both orders', () => {
  const { p } = demo()
  const physical = (level, ascension = 6) => ({
    ...arrows,
    locked: false,
    owner: null,
    ...(level < 80 ? { level, ascension } : {}),
  })
  const after = [physical(70), physical(80)]
  for (const high of [physical(75), undefined]) {
    const heroes = p.team.map((m, i) => ({ ...m, lightcone: arrows, coneSource: i ? physical(60, 5) : high }))
    for (const team of [heroes, heroes.toReversed()])
      for (const bag of [after, after.toReversed()]) {
        const profile = validateProfile({ ...p, team }, catalog)
        const { claims, available } = choices.reserveCones(profile, bag)
        assert.equal(available.length, 0)
        assert.equal(claims.get(heroes[0].charId), after[1])
        assert.equal(claims.get(heroes[1].charId), after[0])
        const allowed = choices.availableCones(profile, team.indexOf(heroes[0]), bag)
        assert.deepEqual(allowed, [after[1]])
      }
  }
})

test('inventory comparison carries provenance and projected growth into the label or note', () => {
  const { p } = demo()
  const owned = [{ ...arrows, owner: '1206', level: 45, ascension: 3, locked: true }]
  const [v] = choices.coneVariants(
    catalog,
    p,
    1,
    { ...empty, borrow: true, locked: true, maxLevel: true },
    owned,
  )
  assert.match(v.note, /45\/50 → 80\/80/)
  assert.match(v.note, /блокир|замок/i)
  assert.ok(v.note.includes(catalog.characters.find((h) => h.id === '1206').name))
})

test('an upgraded superimposition in a replaced file cannot multiply an ally’s sole physical copy', () => {
  const { p, inv } = demo()
  const old = { ...row('1002'), id: '23001', _uid: 'light_cone_1' }
  const fresh = { ...old, superimposition: 2, location: '1102' }
  p.team[0].coneSource = scanner(old).cones[0]
  p.team[0].lightcone = { id: '23001', superimposition: 1 }
  const opt = { ...empty, borrow: true }
  for (const location of ['1102', '1002', '']) {
    const next = scanner({ ...fresh, location }).cones
    assert.deepEqual(choices.coneVariants(catalog, p, 1, opt, next), [])
    assert.deepEqual(choices.availableCones(p, 1, next), [])
    assert.equal(choices.fitsGrowth(p.team[0], choices.reserveCones(p, next, 1).claims.get('1002')), false)
    if (location === '1102') {
      const load = scan.fileEquipment(catalog, p, 1, { ...inv, cones: next })
      assert.equal(load.coneBusy, true)
      assert.equal(load.member, undefined)
      assert.equal(load.withoutCone.lightcone, null)
    }
  }
  // A second source at S1 frees S2 even if the inserted row took the previous number.
  const valid = scanner(fresh, { ...old, _uid: 'light_cone_2' }).cones
  for (const stock of [valid, valid.toReversed()]) {
    const { available, claims } = choices.reserveCones(p, stock, 1)
    assert.equal(available.length, 1)
    assert.equal(available[0].superimposition, 2)
    assert.equal(claims.get('1002').superimposition, 1)
    const [v] = choices.coneVariants(catalog, p, 1, opt, stock)
    assert.equal(v.m.lightcone.superimposition, 2)
    validateProfile({ ...p, team: p.team.with(1, v.m) }, catalog)
  }
})
