import test from 'node:test'
import assert from 'node:assert/strict'
import { makeMember, presets, catalog } from '../server/catalog.js'
import { run, configuration } from '../server/model.js'
import { DATA, OVERRIDES, normalizeConfig } from '../vendor/engine2/index.js'
import { buildContext } from '../vendor/engine2/sim.js'
import { validateProfile } from '../shared/schema.js'
import { parseInventory } from '../shared/inventory.js'
import { save } from '../test-support/fribbels.js'
import { fromInventory, refreshedTeam } from '../web/domain.ts'
import { upgradeVariants } from '../web/loadouts.ts'
function scanned(id, affinitive_eidolons, eidolon = 0) {
  const char = {
    id,
    level: 80,
    eidolon,
    affinitive_eidolons,
    skills: { basic: 6, skill: 10, ult: 10, talent: 10 },
  }
  return parseInventory({ source: 'HSR-Scanner', version: 4, characters: [char], relics: [] }, catalog)
}
const ids = ['1204', '1213', '1308']
for (const id of ids)
  test(id + ' EX1 survives a profile round trip and always stays independent of E0–E6', () => {
    const base = makeMember(id)
    const p = { ...presets[0].profile, team: [{ ...base, eidolon: 0, affinitive: true }] }
    const profile = validateProfile(JSON.parse(JSON.stringify(p)), catalog)
    const {
      members: [m],
    } = buildContext(DATA, normalizeConfig(configuration(profile)), OVERRIDES)
    assert.equal(m.eidolon, 0)
    assert.equal(m.member.affinitive, true)
    const on = upgradeVariants(catalog, profile.team[0], 'next')
    assert.equal(on.filter((row) => row.m.affinitive).length, on.length)
    assert.equal(on.filter((row) => row.label.includes('Судьбоносный')).length, 0)
    const max = { ...base, eidolon: 6 }
    const upgrade = upgradeVariants(catalog, max, 'next').find((row) => row.m.affinitive)
    assert.deepEqual(upgrade.m, { ...max, affinitive: true })
    const others = id === '1308' ? [makeMember('1106')] : []
    const off = run({ ...p, team: [max, ...others] })
    assert.ok(off.warnings.some((x) => x.includes('Судьбоносный')))
    assert.equal(off.total, run({ ...p, team: [{ ...max, affinitive: false }, ...others] }).total)
    assert.notEqual(off.total, run({ ...p, team: [{ ...max, affinitive: true }, ...others] }).total)
  })
test('Regular ranks, an explicit empty scan, unknown state, invalid IDs and confirmed EX1 have different semantics', () => {
  for (const id of ids) {
    const before = { ...makeMember(id), affinitive: true }
    const key = Number(id) * 100 + 1
    for (const [value, expected] of [
      [[key], true],
      [[], false],
      [undefined, undefined],
      [[key + 100], undefined],
      [[String(key)], undefined],
      [true, undefined],
    ]) {
      const inv = scanned(id, value, 6)
      const m = fromInventory(inv, catalog, before)
      assert.equal(m.eidolon, 6)
      assert.equal(m.affinitive, expected, String(value))
      if (value != null && expected == null) assert.ok(inv.warnings.some((x) => x.includes('Судьбоносн')))
    }
  }
  const unknown = scanned('1004', [100401])
  assert.equal(unknown.characters[0].affinitive, undefined)
  assert.ok(unknown.warnings.some((x) => x.includes('Судьбоносн')))
  assert.throws(
    () =>
      validateProfile(
        { ...presets[0].profile, team: [{ ...makeMember('1004'), affinitive: true }] },
        catalog,
      ),
    /Судьбоносн/i,
  )
})
test('Fribbels characterEx is a bitmask. Unknown flags are reported without inventing an upgrade', () => {
  for (const [flag, want, warn] of [
    [undefined, undefined, false],
    [0, false, false],
    [1, true, false],
    [2, false, true],
    [3, true, true],
    ['1', undefined, true],
    [-1, undefined, true],
  ]) {
    const f = save(ids)
    for (const row of f.characters) row.form.characterEx = flag
    const inv = parseInventory(f, catalog)
    assert.deepEqual(
      inv.characters.map((m) => m.affinitive),
      ids.map(() => want),
    )
    assert.equal(!!inv.audit.unsupportedEx, warn, String(flag))
  }
})

test('Refreshing an inventory replaces EX status for each character even when the old bit is missing', () => {
  const p = { ...presets[0].profile, team: ids.map((id) => ({ ...makeMember(id), affinitive: true })) }
  const f = save(ids)
  f.characters[0].form.characterEx = 0
  f.characters[1].form.characterEx = 1
  const team = refreshedTeam(parseInventory(f, catalog), catalog, p)
  assert.deepEqual(
    team.map((m) => m.affinitive),
    [false, true, undefined],
  )
  assert.deepEqual(
    team.map((m) => m.policy),
    p.team.map((m) => m.policy),
  )
})
