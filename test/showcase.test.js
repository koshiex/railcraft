import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseShowcase } from '../shared/showcase.js'
import { equipped, mainValue, SLOTS, validateItems } from '../shared/inventory.js'
import { validateProfile } from '../shared/schema.js'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { DATA, computeStats, OVERRIDES } from '../vendor/engine2/index.js'
import { buildContext } from '../vendor/engine2/sim.js'

import { output, avatar } from '../test-support/showcase.js'

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' vs ' + expected)
test('Enka JSON retains actual affix rolls and excludes identifiers, personal data and precomputed stats', () => {
  const file = output(avatar())
  Object.assign(file, { uid: 'test-private-key', token: 'test-private-key' })
  Object.assign(file.detailInfo, { nickname: 'test-private-key', signature: 'test-private-key' })
  const before = structuredClone(file)
  const parsed = parseShowcase('\ufeff' + JSON.stringify(file), catalog)
  assert.deepEqual(parsed, parseShowcase(file.detailInfo, catalog))
  assert.deepEqual(file, before)
  assert.deepEqual(parsed.characters, [
    { charId: '1102', eidolon: 5, skillLevels: { basic: 6, skill: 10, ult: 9, talent: 8 } },
  ])
  assert.deepEqual(parsed.cones, [{ id: '23001', owner: '1102', superimposition: 2, locked: false }])
  assert.equal(parsed.skipped, 0)
  assert.ok(!JSON.stringify(parsed).includes('test-private-key'))
  assert.ok(!JSON.stringify(parsed).includes('12345'))
  const items = equipped(parsed.items, '1102')
  assert.deepEqual(
    items.map((i) => i.slot),
    SLOTS,
  )
  assert.deepEqual(
    items.map((i) => i.main),
    ['hp', 'atk', 'critRate', 'defPct', 'dmgBonus_Quantum', 'energyRegen'],
  )
  assert.deepEqual(
    items.map((i) => i.setId),
    ['108', '108', '108', '108', '309', '309'],
  )
  assert.deepEqual(items[0].subStats, { spd: 4.3, def: 33.870038, critDmg: 0.162, hpPct: 0.0432 })
  assert.equal(validateItems(items, catalog), true)
  assert.equal(
    parsed.warnings.some((w) => w.includes('SPD')),
    false,
  )
})

test('Enka import preserves hidden SPD in the API and applies E3/E5 trace levels exactly once', () => {
  const file = output(avatar(1102, true))
  const p = structuredClone(presets[0].profile)
  const { characters, cones, items } = parseShowcase(file, catalog)
  const { id, superimposition } = cones[0]
  const member = {
    ...makeMember('1102'),
    ...characters[0],
    lightcone: { id, superimposition },
    relics: { items },
  }
  p.team = [member]
  assert.deepEqual(validateProfile(p, catalog), p)
  close(computeStats(member).spd, 115 + 6 * 4.3)
  const result = run(p)
  assert.ok(result.total > 0 && Number.isFinite(result.total))
  const { skills } = buildContext(DATA, p, OVERRIDES).members[0]
  close(skills.basic.hits[0].mult, 1.1)
  close(skills.skill.hits[0].mult, 3.96)
  close(skills.ult.hits[0].mult, 7.56)
  items[0].subStats.spd = 4.31
  assert.throws(() => validateProfile(p, catalog), /характеристика/)
})

test('Enka resolves all slot-specific main affix indices, including rope which starts with BE and ERR', () => {
  const expected = [
    ['hp'],
    ['atk'],
    ['hpPct', 'atkPct', 'defPct', 'critRate', 'critDmg', 'outgoingHeal', 'effectHitRate'],
    ['hpPct', 'atkPct', 'defPct', 'spd'],
    [
      'hpPct',
      'atkPct',
      'defPct',
      'dmgBonus_Physical',
      'dmgBonus_Fire',
      'dmgBonus_Ice',
      'dmgBonus_Thunder',
      'dmgBonus_Wind',
      'dmgBonus_Quantum',
      'dmgBonus_Imaginary',
    ],
    ['breakEffect', 'energyRegen', 'hpPct', 'atkPct', 'defPct'],
  ]
  for (const [i, stats] of expected.entries())
    for (const [index, main] of stats.entries()) {
      const hero = avatar()
      const piece = hero.relicList[i]
      delete piece.level
      piece.mainAffixId = index + 1
      piece.subAffixList = [
        { affixId: 3, cnt: 1 },
        { affixId: 11, cnt: 1 },
        { affixId: 12, cnt: 1 },
      ]
      if (main === 'breakEffect') piece.subAffixList[2].affixId = 10
      hero.relicList = [piece]
      const result = parseShowcase(output(hero), catalog)
      assert.equal(result.items[0]?.main, main)
      assert.equal(result.items[0].level, 0)
      assert.ok(mainValue(main, 0) > 0)
    }
})

test('Enka rejects impossible affix counts, quality, duplicates, mismatched slots and lower rarities', () => {
  const invalid = [
    (r) => (r.tid = 51081),
    (r) => (r.type = 2),
    (r) => (r.mainAffixId = 2),
    (r) => (r.level = 16),
    (r) => (r.tid = 63091),
    (r) => (r.subAffixList[0].affixId = 1),
    (r) => (r.subAffixList[0].affixId = 3),
    (r) => (r.subAffixList[0].affixId = 13),
    (r) => (r.subAffixList[0].cnt = 0),
    (r) => (r.subAffixList[0].step = 5),
    (r) => (r.subAffixList[0].step = 0.5),
    (r) => (r.subAffixList[2].cnt = 1),
    (r) => (r.subAffixList[2].cnt = 5),
    (r) => (r.subAffixList = null),
    (r) => r.subAffixList.push({ affixId: 2, cnt: 1 }),
  ]
  for (const change of invalid) {
    const hero = avatar()
    change(hero.relicList[0])
    const result = parseShowcase(output(hero), catalog)
    assert.equal(result.skipped, 1, String(change))
    assert.equal(result.items.length, 5)
    assert.ok(result.warnings.length > 0)
  }
})

test('Enka validates actual upgrade totals even when distinct ATK rolls look identical on screen', () => {
  const hero = avatar()
  const head = hero.relicList[0]
  head.subAffixList = [
    { affixId: 2, cnt: 5 },
    { affixId: 3, cnt: 1 },
    { affixId: 5, cnt: 1 },
    { affixId: 6, cnt: 1 },
  ]
  const { items } = parseShowcase(output(hero), catalog)
  assert.equal(validateItems(items, catalog), true)
  close(items[0].subStats.atk, 16.935019 * 5)
  head.subAffixList[0] = { affixId: 2, cnt: 4, step: 8 }
  const invalid = parseShowcase(output(hero), catalog)
  assert.equal(invalid.skipped, 1)
})

test('Enka handles omitted E0, enhanced nodes, partial traces, duplicate heroes and invalid cones', () => {
  const a = avatar(1205, true)
  delete a.rank
  a.skillTreeList = a.skillTreeList.slice(-4)
  const b = avatar(1212)
  b.equipment.level = 70
  const c = avatar(1002)
  c.level = 69
  c.promotion = 5
  const d = avatar()
  d.skillTreeList.find((s) => s.pointId === 1102002).level = 12
  d.equipment.tid = 99999
  const result = parseShowcase(output(a, b, c, d, a, avatar(9999)), catalog)
  assert.deepEqual(
    result.characters.map((c) => [c.charId, c.eidolon]),
    [
      ['1205', 0],
      ['1212', 5],
    ],
  )
  assert.deepEqual(
    result.cones.map((c) => [c.owner, c.id]),
    [
      ['1205', '23001'],
      ['1212', '23001'],
    ],
  )
  assert.ok(!result.items.some((i) => ['1002', '9999'].includes(i.owner)))
  assert.equal(equipped(result.items, '1205').length, 6)
  assert.equal(new Set(result.items.map((i) => i.id)).size, result.items.length)
  assert.ok(result.warnings.some((w) => /след/.test(w)))
})

test('Enka does not infer character levels from a different hero, duplicated or missing skills', () => {
  const a = avatar(),
    b = avatar(1205),
    c = avatar(1212)
  a.skillTreeList = b.skillTreeList
  b.skillTreeList.push(b.skillTreeList.at(-1))
  delete c.skillTreeList
  const result = parseShowcase(output(a, b, c), catalog)
  assert.equal(result.characters.length, 0)
  assert.ok(result.warnings.length)
})

test('Enka ignores both pieces in a duplicate equipped slot and rejects malformed input', () => {
  const a = avatar()
  a.relicList[1] = a.relicList[0]
  const result = parseShowcase(output(a), catalog)
  assert.equal(result.items.length, 4)
  assert.equal(result.skipped, 2)
  for (const invalid of [
    'bad',
    ' '.repeat(10 * 1024 * 1024 + 1),
    null,
    {},
    [],
    { relics: [] },
    output(...Array(501)),
  ]) {
    assert.throws(() => parseShowcase(invalid, catalog), /Enka/)
  }
})

test('Enka tolerates unspent passive nodes and missing equipment without assuming hidden stats', () => {
  const a = avatar()
  delete a.equipment
  delete a.relicList
  delete a.skillTreeList[0].level
  const parsed = parseShowcase(output(a), catalog)
  assert.equal(parsed.characters.length, 1)
  assert.equal(parsed.items.length + parsed.cones.length, 0)
  assert.ok(parsed.warnings.some((w) => w.includes('след')))
  assert.ok(parseShowcase(output(), catalog).warnings.some((w) => w.includes('пуста')))
  a.relicList = { tid: 61011 }
  assert.ok(parseShowcase(output(a), catalog).warnings.some((w) => w.includes('список')))
  a.relicList = Array(7).fill(avatar().relicList[0])
  assert.equal(parseShowcase(output(a), catalog).skipped, 7)
  a.relicList = []
  a.skillTreeList[0] = null
  assert.equal(parseShowcase(output(a), catalog).characters.length, 0)
})

// Reference coefficients from ExcelOutput/RelicSubAffixConfig, group 5.
test('Enka accepts each legal roll sum in all twelve substats, including fractional Speed', () => {
  const reference = [
    ['hp', 33.87004, 4.233755],
    ['atk', 16.935019, 2.116877],
    ['def', 16.935019, 2.116877],
    ['hpPct', 0.034560002, 0.0043200003],
    ['atkPct', 0.034560002, 0.0043200003],
    ['defPct', 0.0432, 0.0054],
    ['spd', 2, 0.3],
    ['critRate', 0.02592, 0.0032400002],
    ['critDmg', 0.05184, 0.0064800004],
    ['effectHitRate', 0.034560002, 0.0043200003],
    ['effectRes', 0.034560002, 0.0043200003],
    ['breakEffect', 0.05184, 0.0064800004],
  ]
  const a = avatar()
  const [head, hands] = a.relicList
  for (const [index, [key, base, increment]] of reference.entries()) {
    const affixId = index + 1
    const piece = key === 'hp' ? hands : head
    a.relicList = [piece]
    const filler = [3, 4, 5, 6]
      .filter((id) => id !== affixId)
      .slice(0, 3)
      .map((id) => ({ affixId: id, cnt: 1 }))
    for (let cnt = 1; cnt <= 6; cnt++)
      for (let step = 0; step <= cnt * 2; step++) {
        piece.level = 3 * (cnt - 1)
        piece.subAffixList = [{ affixId, cnt, step }, ...filler]
        const result = parseShowcase(output(a), catalog)
        assert.equal(result.skipped, 0, result.warnings.join(' '))
        close(result.items[0].subStats[key], base * cnt + increment * step)
      }
  }
})

test('Novaflare is the advertised version for refreshed kits and explicit Enka mismatches are visible', () => {
  const legacy = avatar(1102)
  const absent = avatar(1004)
  delete absent.enhancedId
  const current = avatar(1306, true)
  const future = { ...avatar(1212), enhancedId: 2 }
  const a = avatar(1308)
  const rows = parseShowcase(output(legacy, absent, current, future, a), catalog)
  const notes = rows.warnings.filter((w) => w.includes('Novaflare')).join(' ')
  assert.match(notes, /Зеле/)
  assert.match(notes, /Цзинлю/)
  assert.doesNotMatch(notes, /Вельт|Ахерон|Искорка/)
  assert.equal(rows.characters.length, 5)
  const p = { ...presets[0].profile, team: [makeMember('1102'), makeMember('1306'), makeMember('1308')] }
  const note = run(p)
    .warnings.filter((w) => w.includes('Novaflare'))
    .join(' ')
  assert.match(note, /Зеле, Искорка/)
  assert.doesNotMatch(note, /Ахерон/)
})
