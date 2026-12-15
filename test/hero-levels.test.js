import test from 'node:test'
import assert from 'node:assert/strict'
import { parseShowcase } from '../shared/showcase.js'
import { parseInventory } from '../shared/inventory.js'
import { validateProfile } from '../shared/schema.js'
import { makeMember, catalog, presets } from '../server/catalog.js'
import { preview, run, rank } from '../server/model.js'
import { elationHit } from '../vendor/engine2/formula.js'
import { hookApi, advance, logToArray } from '../vendor/engine2/sim.js'
import { avatar, output } from '../test-support/showcase.js'
import { setup, close } from '../test-support/battle.js'
import { fromInventory } from '../web/domain.ts'
import { upgradeVariants } from '../web/loadouts.ts'

const profile = (level) => ({
  ...presets[0].profile,
  team: [{ ...makeMember('1102'), relics: null, lightcone: null, level }],
})
test('last ascension uses base growth, gates minor nodes, and keeps 80 as the default', () => {
  for (const bad of [69, 81, 75.1, '70', null]) assert.throws(() => validateProfile(profile(bad), catalog))
  for (const level of [70, 74, 75, 79, 80]) {
    const p = profile(level)
    const expected = level < 75 ? [9, 10] : level < 80 ? [10] : []
    const validated = validateProfile(p, catalog)
    assert.deepEqual(validated.team[0].inactiveTraces ?? [], expected)
    const s = preview(p, 0).sources
    close(s.hp.base, 430.848 + 6.336 * (level - 1))
    close(s.def.base, 168.3 + 2.475 * (level - 1))
    close(s.atk.base, 296.208 + 4.356 * (level - 1))
    close(s.spd.base, 115)
    p.team[0].inactiveTraces = [1, 10]
    assert.deepEqual(validateProfile(p, catalog).team[0].inactiveTraces, level < 75 ? [1, 9, 10] : [1, 10])
  }
  assert.deepEqual(run(profile(80)).panels, run(profile(undefined)).panels)
})
test('upgrading a character preserves closed nodes and each ranked fight reproduces after apply', () => {
  const p = validateProfile(profile(74), catalog)
  const choices = upgradeVariants(catalog, p.team[0], 'all')
  assert.ok(!choices.some((v) => v.label.startsWith('Малый след')))
  const ups = choices.filter((v) => v.m.level !== 74)
  assert.deepEqual(
    ups.map((v) => v.m.level),
    [75, 76, 77, 78, 79, 80],
  )
  assert.deepEqual(ups.at(-1).m.inactiveTraces, [9, 10])
  const rows = rank(
    p,
    0,
    ups.map((v) => v.m),
  ).rows
  const best = run({ ...p, team: [ups.at(-1).m] })
  assert.equal(rows.find((row) => row.index === 5).total, best.total)
  assert.ok(best.total > run(p).total)
  const node = upgradeVariants(catalog, ups[0].m, 'next').find((v) => v.label.startsWith('Малый след'))
  assert.deepEqual(node.m.inactiveTraces, [10])
})
test('level 75 uses owner level for DEF, break, burn, super break and Elation', () => {
  const { ctx, st, cast } = setup([1105], {
    gear: [{ level: 75 }],
    stats: [{ breakEffect: 0, spd: 25 }],
    enemy: { allowBreak: true, toughness: 30, spd: 100, weak: ['Fire'] },
  })
  ctx.members[0].element = 'Fire'
  const owner = hookApi(st, ctx, 0)
  owner.addBuff({ key: 'test', stat: 'superBreak', value: 1 })
  const def = 950 / 1950
  const hit = cast('basic')
  close(hit.hits[0].dmg, 1000 * def * 0.9)
  close(st.byType.break, 2 * 3239.9758 * 0.75 * def * 0.9)
  close(st.enemy.dots.find((d) => d.key === 'break:Fire').hit.base, 3239.9758)
  cast('basic')
  close(st.byType.superBreak, 3239.9758 * def)
  advance(st, ctx)
  const burns = logToArray(st.log).filter((e) => e.action === 'DoT')
  assert.deepEqual(
    burns.map((b) => b.av),
    [125, 225],
  )
  close(burns[0].damage, 3239.9758 * def)
  close(burns[1].damage, 3239.9758 * def * 0.9)
  close(st.byType.dot, 3239.9758 * def * 1.9)
  close(elationHit({ attackerLevel: 75, targetLevel: 80, multiplier: 1 }).damage, 6479.9517 * def)
})
test('Scanner and Enka levels distinguish 70/70 from 70/80 without retaining a previous level', () => {
  const member = makeMember('1102')
  const row = { id: '1102', level: 70, eidolon: 1, skills: member.skillLevels }
  for (const ascension of [undefined, 5, 6]) {
    const scanner = parseInventory({ relics: [], characters: [{ ...row, ascension }] }, catalog)
    const a = avatar()
    a.level = 70
    a.promotion = ascension
    const enka = parseShowcase(output(a), catalog)
    for (const inv of [scanner, enka]) {
      if (ascension !== 6) assert.equal(inv.characters.length, 0)
      else {
        const result = fromInventory(inv, catalog, member)
        assert.equal(result.level, 70)
        assert.deepEqual(result.inactiveTraces, [9, 10])
        const full = fromInventory(parseShowcase(output(avatar()), catalog), catalog, result)
        assert.equal(full.level ?? 80, 80)
      }
    }
  }
  const inv = parseInventory(
    {
      relics: [],
      characters: [
        { ...row, level: 75 },
        { ...row, id: '1004', level: 75, ascension: 5 },
      ],
    },
    catalog,
  )
  assert.equal(inv.characters.length, 1)
  assert.equal(inv.characters[0].level, 75)
  assert.deepEqual(inv.characters[0].inactiveTraces, [10])
})

test('historical panel experiments use level-specific raw break and elation bases even at low promotions', async () => {
  const { breakBase, elationBase } = await import('../vendor/engine2/formula.js')
  for (const [level, b, e] of [
    [1, 54, 108],
    [4, 67.52638, 135.05276],
    [40, 363.6658, 727.3316],
    [60, 1640.3068, 3280.6135],
  ]) {
    assert.equal(breakBase(level), b)
    assert.equal(elationBase(level), e)
  }
})
