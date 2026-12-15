import test from 'node:test'
import assert from 'node:assert/strict'
import { card, records } from '../test-support/hoyolab.js'
import { avatar, output } from '../test-support/showcase.js'
import { parseShowcase } from '../shared/showcase.js'
import { parseHoYoLab } from '../shared/hoyolab.js'
import { projectSpeed, equipped, validateItems, combinations, mainValue } from '../shared/inventory.js'
import { hoyoSnapshot } from '../shared/hoyolab/snapshot.js'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { fromInventory, refreshedTeam } from '../web/domain.ts'
import { scanTeams } from '../web/floor-teams.ts'
import { run } from '../server/model.js'

const read = (...rows) => parseHoYoLab(records(...rows), catalog)
const ids = ['1102', '1101', '1106', '1217', '1001', '1407', '1204', '1511']
const copy = (id) => {
  const m = card(+id)
  const template = makeMember(id)
  m.equip.id = Number(template.lightcone.id)
  return m
}
const point = (m, n) => m.skills.find((s) => +s.point_id === m.id * 1000 + n)
test('equipped account from HoYoLAB feeds the same level, cone, gear, hidden speed and full combat report as known stats', () => {
  const m = card()
  m.rank = 5
  const file = records(m)
  const a = parseHoYoLab(file, catalog)
  assert.equal(a.origin, 'hoyolab')
  assert.equal(a.items.length, 6)
  assert.equal(a.hoyo.cards.length, 1)
  assert.equal(a.hoyo.cards[0].ready, true)
  assert.equal(a.skipped, 0)
  assert.deepEqual(a.hoyo.snapshot, hoyoSnapshot(file))
  assert.deepEqual(parseHoYoLab(a.hoyo.snapshot, catalog), a)
  assert.doesNotMatch(JSON.stringify(a), /test-private|985761234/)
  const ref = avatar(1102, true)
  for (const piece of ref.relicList) piece.subAffixList[0].step = 0
  const b = parseShowcase(output(ref), catalog)
  assert.deepEqual(a.characters, b.characters)
  const canonical = (items) => items.map(({ id: _id, ...piece }) => piece)
  assert.deepEqual(canonical(a.items), canonical(b.items))
  assert.equal(a.cones[0].owner, '1102')
  assert.equal(a.cones[0].id, '23001')
  assert.equal(a.cones[0].superimposition, 2)
  assert.equal(a.speedBounds.rows.length, 6)
  assert.equal(validateItems(a.items, catalog), true)
  const hi = projectSpeed(a, 'high')
  assert.equal(hi.items[0].subStats.spd, 4.9)
  assert.equal(a.items[0].subStats.spd, 4)
  assert.deepEqual(projectSpeed(hi, 'low'), a)
  const app = (inv) =>
    validateProfile(
      { ...presets[0].profile, team: [fromInventory(inv, catalog, makeMember('1102'))] },
      catalog,
    )
  const r = run(app(a))
  assert.ok(r.total > 0)
  assert.equal(r.total, run(app(b)).total)
  assert.notEqual(r.panels[0].spd, run(app(hi)).panels[0].spd)
  assert.doesNotMatch(JSON.stringify(app(a)), /avatar_list|test-private|985761234/)
})

test('the 8-person roster has distinct item and cone copies and preserves user tactics on refresh', () => {
  const a = read(...ids.map(copy))
  assert.equal(a.items.length, 48)
  assert.equal(a.characters.length, 8)
  assert.equal(new Set(a.items.map((x) => x.id)).size, 48)
  assert.equal(a.cones.length, 8)
  assert.equal(scanTeams(catalog, a).available.length, 8)
  for (const id of ids) assert.ok(validateItems(equipped(a.items, id), catalog))
  const p = structuredClone(presets[0].profile)
  p.team = ids.slice(0, 4).map((id) => makeMember(id))
  p.team[1].policy.buffTarget = p.team[0].charId
  const team = refreshedTeam(a, catalog, p)
  assert.equal(team[1].policy.buffTarget, p.team[0].charId)
  assert.equal(team[3].lightcone.superimposition, 2)
  assert.ok(run(validateProfile({ ...p, team }, catalog)).total > 0)
  assert.equal(refreshedTeam(read(card()), catalog, p), undefined)
  const variants = combinations(a.items, { charId: '1102' })
  assert.equal(variants.total, 1)
  assert.ok(variants.variants[0].every((x) => x.owner === '1102'))
})
test('public summaries and partial cards do not silently invent skills or fill empty slots', () => {
  const basic = card()
  for (const part of [...basic.relics, ...basic.ornaments]) {
    part.main_property = null
    delete part.properties
  }
  delete basic.skills
  const result = read(basic)
  assert.equal(result.items.length, 0)
  assert.equal(result.characters.length, 0)
  assert.equal(result.hoyo.cards[0].ready, false)
  assert.match(result.hoyo.cards[0].issues.join(' '), /кратк|скрыт|подробн/i)
  const unknown = card(9999)
  const short = card(1101)
  short.skills.pop()
  short.ornaments.pop()
  const low = card(1204)
  low.level = 40
  const a = read(card(), unknown, short, low)
  assert.deepEqual(
    a.characters.map((x) => x.charId),
    ['1102'],
  )
  assert.equal(a.items.length, 17)
  assert.equal(a.skipped, 6)
  assert.equal(a.hoyo.cards.length, 4)
  assert.ok(a.hoyo.cards.slice(1).every((x) => !x.ready && x.issues.length))
  assert.equal(a.items.filter((x) => x.owner === '1204').length, 6)
  assert.doesNotMatch(JSON.stringify(a), /test-private/)
})

test('ordinary slots, planar ids and displayed stat strings are checked individually', () => {
  const m = card()
  m.relics[0].properties.push({ property_type: 52, value: '1234%', is_preview: true })
  m.relics[1].properties[0].value = '4.30'
  m.relics[1].properties[2].value = '16,2 %'
  m.ornaments[0].main_property.value = '38.8803%'
  const a = read(m)
  assert.equal(a.items.length, 6)
  assert.equal(a.items[1].subStats.spd, 4.3)
  assert.equal(a.items[1].subStats.critDmg, 0.162)
  assert.equal(a.speedBounds.rows.length, 5)
  for (const patch of [
    (r) => (r.id = 61084),
    (r) => (r.rarity = 4),
    (r) => (r.level = 16),
    (r) => (r.main_property.property_type = 51),
    (r) => (r.main_property.value = '999'),
    (r) => (r.properties[2].value = '6.2%'),
    (r) => (r.properties[1].value = '33%'),
    (r) => (r.properties[2].property_type = 55),
    (r) => (r.properties[0].value = '4.31'),
    (r) => r.properties.pop(),
    (r) => (r.properties[3] = r.properties[0]),
    (r) => (r.main_property = null),
    (r) => (r.properties[1].value = '2foo'),
  ]) {
    const x = card()
    patch(x.relics[0])
    const b = read(x)
    assert.equal(b.skipped, 1, patch.toString())
    assert.equal(b.items.length, 5)
    assert.equal(b.hoyo.cards[0].ready, false)
    assert.ok(b.hoyo.cards[0].issues.length)
  }
  for (const [i, element] of [
    'Physical',
    'Fire',
    'Ice',
    'Thunder',
    'Wind',
    'Quantum',
    'Imaginary',
  ].entries()) {
    const x = card()
    x.ornaments[0].main_property = { property_type: 12 + 2 * i, value: '38.8%' }
    assert.equal(read(x).items[4].main, 'dmgBonus_' + element)
  }
})

test('HoYoLAB times already includes the starting roll and constrains uncertain SPD per line', () => {
  const row = card()
  const head = row.relics[0]
  head.properties = [
    { property_type: 51, value: '10', times: 4 },
    { property_type: 31, value: '33', times: 2 },
    { property_type: 53, value: '5.1%' },
    { property_type: 32, value: '4.3%', times: 1 },
  ]
  const a = read(row)
  assert.equal(a.items[0].subStats.spd, 10.1)
  assert.equal(projectSpeed(a, 'high').items[0].subStats.spd, 10.4)
  head.properties[0].times = 5
  assert.equal(read(row).items[0].subStats.spd, 10)
  assert.equal(projectSpeed(read(row), 'high').items[0].subStats.spd, 10.9)
  head.properties[0].times = 1
  assert.equal(read(row).skipped, 1)
})
test('ambiguous owners and duplicate slots never produce two usable copies', () => {
  const twice = read(card(), card(), card(1001))
  assert.equal(twice.items.length, 6)
  assert.equal(twice.cones.length, 1)
  assert.equal(twice.characters.length, 1)
  assert.equal(twice.skipped, 12)
  const x = card()
  x.ornaments.push(x.ornaments[0])
  const a = read(x)
  assert.equal(a.items.length, 5)
  assert.equal(a.skipped, 2)
  assert.equal(
    a.items.find((x) => x.slot === 'sphere'),
    undefined,
  )
})
test('only the final character promotion is usable. Ambiguous cone promotion is separate and explicit', () => {
  const m = card()
  m.level = 70
  m.equip.level = 20
  const a = read(m)
  assert.equal(a.characters.length, 0)
  assert.equal(a.cones.length, 0)
  assert.equal(a.items.length, 6)
  m.promotion = 6
  m.equip.promotion = 0
  const b = read(m)
  assert.equal(b.characters[0].level, 70)
  assert.deepEqual(b.characters[0].inactiveTraces, [9, 10])
  assert.equal(b.cones[0].ascension, 0)
  assert.equal(b.cones[0].level, 20)
  m.equip.promotion = 1
  assert.equal(read(m).cones[0].ascension, 1)
  m.equip.level = 79
  delete m.equip.promotion
  assert.equal(read(m).cones[0].ascension, 6)
  m.equip = null
  assert.equal(read(m).cones.length, 0)
})
test('locked passives, enhanced skill prefixes, EX and extra skill branches are distinct from ordinary ranks', () => {
  const m = card(1204)
  m.ex_ranks = [{ id: 120401, is_unlocked: true }]
  point(m, 203).is_activated = false
  point(m, 201).level = 0
  const h = read(m).characters[0]
  assert.deepEqual(h.inactiveTraces, [1, 3])
  assert.equal(h.affinitive, true)
  m.ex_ranks[0].is_unlocked = false
  assert.equal(read(m).characters[0].affinitive, false)
  const n = card()
  for (const node of n.skills) node.point_id = String(+node.point_id + 10000000)
  assert.equal(read(n).characters[0].skillLevels.basic, 6)
  const s = card(1407)
  s.servant_detail.servant_skills = [
    { point_id: '1407301', level: 4 },
    { point_id: '1407302', level: 3 },
  ]
  assert.equal(read(s).characters[0].skillLevels.memo, 4)
  assert.equal(read(s).characters[0].skillLevels.memoTalent, 3)
  const e = card(1511)
  e.skills.push({ point_id: 1511420, level: 7 })
  assert.equal(read(e).characters[0].skillLevels.elation, 7)
  point(e, 1).point_id = '1001001'
  assert.equal(read(e).characters.length, 0)
})
test('the eidolon bonus is applied once even if a source reports visibly boosted skill levels', () => {
  const m = card()
  m.rank = 5
  for (const [ix, bonus] of [1, 2, 2, 2].entries()) {
    const node = point(m, ix + 1)
    node.level += bonus
    node.is_rank_work = true
  }
  assert.deepEqual(read(m).characters[0].skillLevels, { basic: 6, skill: 10, ult: 9, talent: 8 })
  m.rank = 0
  assert.equal(read(m).characters.length, 0)
})
test('every supported chest, feet and rope property can be projected using a legal four-line item', () => {
  for (const [i, map] of [
    [
      2,
      {
        32: 'hpPct',
        33: 'atkPct',
        34: 'defPct',
        52: 'critRate',
        53: 'critDmg',
        55: 'outgoingHeal',
        56: 'effectHitRate',
      },
    ],
    [3, { 32: 'hpPct', 33: 'atkPct', 34: 'defPct', 51: 'spd' }],
    [5, { 32: 'hpPct', 33: 'atkPct', 34: 'defPct', 59: 'breakEffect', 54: 'energyRegen' }],
  ])
    for (const [id, main] of Object.entries(map)) {
      const m = card()
      const piece = [...m.relics, ...m.ornaments][i]
      const v = mainValue(main, 15)
      piece.main_property = {
        property_type: +id,
        value: main === 'spd' ? String(Math.floor(v)) : Math.floor(1000 * v) / 10 + '%',
      }
      piece.properties = [
        { property_type: 27, value: '67' },
        { property_type: 29, value: '33' },
        { property_type: 31, value: '33' },
        { property_type: 57, value: '6.9%' },
      ]
      assert.equal(read(m).items[i].main, main)
    }
})

test('an equipped but unresolved cone cannot be quietly replaced with an empty slot', () => {
  const m = card()
  const p = { ...presets[0].profile, team: [makeMember('1102')] }
  for (const invalid of [{ level: 70 }, { id: 99999 }, { rank: 0 }, { level: 20, promotion: 4 }]) {
    const a = read({ ...m, equip: { ...m.equip, ...invalid } })
    assert.equal(a.characters.length, 0)
    assert.equal(a.items.length, 6)
    assert.equal(a.hoyo.cards[0].ready, false)
    assert.equal(refreshedTeam(a, catalog, p), undefined)
  }
  const none = read({ ...m, equip: null })
  assert.equal(none.hoyo.cards[0].ready, true)
  assert.equal(refreshedTeam(none, catalog, p)[0].lightcone, null)
})

test('the roster size and order of optional fields do not change the counts on update', async () => {
  const { rosterChanges } = await import('../shared/hoyolab.js')
  const source = catalog.characters.map((h) => copy(h.id))
  const previous = read(...source)
  assert.equal(previous.items.length, source.length * 6)
  assert.equal(previous.cones.length, source.length)
  assert.equal(previous.characters.length, source.length)
  const changed = structuredClone(source).reverse()
  for (const row of changed) {
    row.skills.reverse()
    row.relics.reverse()
    for (const relic of row.relics) relic.properties.reverse()
  }
  const compare = (next) => rosterChanges(previous.hoyo.snapshot, read(...next).hoyo.snapshot)
  assert.deepEqual(compare(changed), { added: 0, updated: 0, gone: 0 })
  changed.pop()
  changed[1].equip.rank = 5
  changed[2].rank = 3
  changed[3].relics[0].level = 0
  changed[4].name = 'test-private-changed'
  changed.push(card(9989))
  assert.deepEqual(compare(changed), { added: 1, updated: 3, gone: 1 })
})

test('confirm only missing promotions. Snapshot corrections are reversible and keep the chosen speed bound', async () => {
  const { adjustHoYoLab } = await import('../shared/hoyolab.js')
  for (const [cap, level] of [20, 30, 40, 50, 60, 70].entries()) {
    const m = card()
    m.level = 70
    m.equip.level = level
    const a = projectSpeed(read(card(1001), m), 'high')
    assert.equal(a.hoyo.cards[1].confirmHero, true)
    assert.deepEqual(a.hoyo.cards[1].coneCaps, [cap, cap + 1])
    const b = adjustHoYoLab(a, catalog, 1, 'hero', 6)
    assert.equal(b.characters.length, 1)
    for (const n of [cap, cap + 1]) {
      const d = adjustHoYoLab(b, catalog, 1, 'cone', n)
      assert.equal(d.hoyo.cards[1].ready, true)
      assert.equal(d.characters[1].level, 70)
      assert.equal(d.cones[1].ascension, n)
      assert.equal(d.items[6].subStats.spd, 4.9)
      assert.deepEqual(projectSpeed(parseHoYoLab(d.hoyo.snapshot, catalog), 'high'), d)
      assert.deepEqual(adjustHoYoLab(d, catalog, 1, 'cone', null), b)
    }
    assert.deepEqual(adjustHoYoLab(b, catalog, 1, 'hero', null), a)
    assert.equal(a.hoyo.snapshot.avatar_list[1].adjustments, undefined)
    const raw = structuredClone(a.hoyo.snapshot)
    Object.assign(raw.avatar_list[1], { promotion: 5, adjustments: { hero: 6, cone: cap + 1 } })
    raw.avatar_list[1].equip.promotion = cap
    const overridden = parseHoYoLab(raw, catalog)
    assert.equal(overridden.hoyo.cards[1].ready, false)
    assert.equal(overridden.cones[1].ascension, cap)
  }
})

test('under cap E3/E5 trace interpretation may be changed explicitly without overriding unambiguous or foreign nodes', async () => {
  const { adjustHoYoLab } = await import('../shared/hoyolab.js')
  const m = card()
  m.rank = 5
  const base = read(m)
  assert.equal(base.hoyo.cards[0].confirmRanks, true)
  const corrected = adjustHoYoLab(base, catalog, 0, 'ranks', 1)
  assert.deepEqual(corrected.characters[0].skillLevels, { basic: 5, skill: 8, ult: 7, talent: 6 })
  assert.deepEqual(adjustHoYoLab(corrected, catalog, 0, 'ranks', null), base)
  point(m, 1).level = 7
  assert.equal(read(m).hoyo.cards[0].confirmRanks, false)
  assert.equal(read(m).characters[0].skillLevels.basic, 6)
  const n = card(1001)
  for (const p of n.skills) p.point_id = String(+p.point_id + 10000000)
  assert.equal(read(n).characters.length, 0)
})

test('publicly displayed substat increments and total rolls give the same result only for a consistent whole relic', () => {
  // Blade, hands. Numeric display only. https://www.hoyolab.com/article/25057435
  const m = card()
  const hands = m.relics[1]
  hands.properties = [
    { property_type: 51, value: '7', times: 2 },
    { property_type: 53, value: '21.3%', times: 3 },
    { property_type: 56, value: '3.8%', times: 0 },
    { property_type: 59, value: '5.8%', times: 0 },
  ]
  const increments = read(m)
  assert.equal(increments.items.length, 6)
  for (const p of hands.properties) p.times++
  assert.deepEqual(read(m).items, increments.items)
  hands.properties[0].times--
  assert.equal(read(m).skipped, 1)
})

test('gear cannot restore a character with unreadable equipment, but loose relics remain available for comparisons', async () => {
  const { fileEquipment } = await import('../web/scan.ts')
  const m = card()
  const p = { ...presets[0].profile, team: [makeMember('1102')] }
  m.equip.level = 70
  const a = read(m)
  const info = fileEquipment(catalog, p, 0, a)
  assert.equal(info.own.length, 6)
  assert.equal(info.member, undefined)
  assert.equal(info.withoutCone, undefined)
  assert.equal(combinations(a.items, { charId: '1102' }).total, 1)
})

test('only missing EX ranks can be supplied in a local preview and explicit locked/unlocked values win', async () => {
  const { adjustHoYoLab } = await import('../shared/hoyolab.js')
  for (const id of [1204, 1213, 1308]) {
    const row = card(id)
    const a = read(row)
    assert.equal(a.hoyo.cards[0].confirmEx, true)
    assert.equal(a.characters[0].affinitive, undefined)
    for (const value of [1, 0]) {
      const b = adjustHoYoLab(a, catalog, 0, 'ex', value)
      assert.equal(b.characters[0].affinitive, Boolean(value))
      assert.deepEqual(parseHoYoLab(b.hoyo.snapshot, catalog), b)
      assert.deepEqual(adjustHoYoLab(b, catalog, 0, 'ex', null), a)
      const explicit = structuredClone(b.hoyo.snapshot)
      explicit.avatar_list[0].ex_ranks = [{ id: id * 100 + 1, is_unlocked: !value }]
      const result = parseHoYoLab(explicit, catalog)
      assert.equal(result.characters[0].affinitive, !value)
      assert.equal(result.hoyo.cards[0].confirmEx, false)
    }
  }
})
