import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { parseInventory } from '../shared/inventory.js'
import { parseShowcase } from '../shared/showcase.js'
import { run, rank } from '../server/model.js'
import { avatar, output } from '../test-support/showcase.js'
import { setup } from '../test-support/battle.js'
import { fromInventory } from '../web/domain.ts'
import { upgradeVariants } from '../web/loadouts.ts'

const levels = { basic: 5, skill: 10, ult: 8, talent: 9 }
const profile = (id, extra = {}) => ({
  ...presets[0].profile,
  team: [{ ...makeMember(id), skillLevels: { ...levels, ...extra } }],
})
const raw = (id, extra = {}, skills = {}) => ({
  id,
  level: 80,
  eidolon: 3,
  skills: { ...levels, ...skills },
  ...extra,
})
test('Kel-Z and Enka use base ranks for skills 301, 302 and 420 without applying E3 twice', () => {
  const a = avatar(1402),
    b = avatar(1501)
  for (const x of [a, b]) x.rank = 3
  a.skillTreeList.push({ pointId: 1402301, level: 2 }, { pointId: 1402302, level: 3 })
  b.skillTreeList.push({ pointId: 1501420, level: 4 })
  const scan = parseInventory(
    {
      relics: [],
      characters: [raw('1402', { memosprite: { skill: 2, talent: 3 } }), raw('1501', {}, { elation: 4 })],
    },
    catalog,
  )
  for (const inv of [scan, parseShowcase(output(a, b), catalog)]) {
    const m = fromInventory(inv, catalog, makeMember('1402'))
    const e = fromInventory(inv, catalog, makeMember('1501'))
    assert.equal(m.skillLevels.memo, 2)
    assert.equal(m.skillLevels.memoTalent, 3)
    assert.equal(e.skillLevels.elation, 4)
    const { ctx } = setup([1402, 1501], { gear: [m, e] })
    assert.equal(ctx.members[0].ch.memory[1][0], 0.66)
    assert.equal(ctx.members[0].ch.memory[3][0], 50.6)
    assert.equal(ctx.members[1].skills.elation.params[0], 0.175)
  }
})
test('level caps and skill type are validated per Path, absent ranks retain prior damage', () => {
  for (const [id, extra] of [
    ['1102', { memo: 1 }],
    ['1502', { elation: 11 }],
    ['1501', { memoTalent: 5 }],
    ['8008', { memoTalent: 0 }],
    ['1402', { memo: 7 }],
    ['1402', { elation: 4 }],
  ]) {
    assert.throws(() => validateProfile(profile(id, extra), catalog))
  }
  for (const [id, extra] of [
    ['1501', { elation: 10 }],
    ['1402', { memo: 6, memoTalent: 6 }],
    ['8008', { memo: 6, memoTalent: 6 }],
  ]) {
    const p = profile(id)
    assert.deepEqual(validateProfile(p, catalog).team[0].skillLevels, { ...levels, ...extra })
    assert.deepEqual(run(profile(id, extra)), run(p))
  }
  const inv = parseInventory(
    {
      relics: [],
      characters: [raw('1407', { memosprite: { skill: 7, talent: 1 } }), raw('1506', {}, { elation: 0 })],
    },
    catalog,
  )
  assert.equal(inv.characters[0].skillLevels.memoTalent, 1)
  assert.equal(inv.characters[0].skillLevels.memo, 6)
  assert.equal(inv.characters[1].skillLevels.elation, 10)
  assert.ok(inv.warnings.some((w) => /максимальн/.test(w)))
})
test('lower Path-specific ranks affect combat and are independent upgrade candidates', () => {
  for (const [id, extra] of [
    ['1402', { memo: 1, memoTalent: 2 }],
    ['1501', { elation: 1 }],
  ]) {
    const p = profile(id, extra)
    const m = p.team[0]
    const choices = upgradeVariants(catalog, m, 'all')
    for (const [key, n] of Object.entries(extra)) {
      const upgrades = choices.filter((x) => x.m.skillLevels[key] !== n)
      const cap = key === 'elation' ? 10 : 6
      assert.equal(upgrades.length, cap - n)
      assert.equal(upgrades.at(-1).m.skillLevels[key], cap)
      const row = rank(p, 0, [upgrades.at(-1).m]).rows.find((x) => x.index === 0)
      assert.equal(row.total, run({ ...p, team: [upgrades.at(-1).m] }).total)
    }
    assert.notEqual(run(p).total, run(profile(id)).total)
  }
})

test('Novaflare retains sub-basis point precision before calculating DEF, resistance and healing', () => {
  const { ctx } = setup([1006, 1217], {
    gear: [{ skillLevels: { skill: 8, ult: 7, talent: 9 } }, { skillLevels: { talent: 2 } }],
  })
  const wolf = ctx.members[0].skills
  assert.equal(wolf.skill.params[5], 0.12375)
  assert.equal(wolf.ult.params[2], 0.41625)
  assert.equal(wolf.talent.params[0], 0.09375)
  assert.equal(wolf.talent.params[2], 0.05625)
  assert.equal(ctx.members[1].skills.talent.params[2], 0.031875)
})
