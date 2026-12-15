import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalog, presets } from '../server/catalog.js'
import { configuration, bases, rank } from '../server/model.js'
import { DATA, OVERRIDES, normalizeConfig } from '../vendor/engine2/index.js'
import { buildContext } from '../vendor/engine2/sim.js'
import { projectSheet, meets } from '../web/sheets.ts'
import { validateProfile } from '../shared/schema.js'

const p = presets.find((q) => q.name.includes('Обмен снаряжением')).profile
const expected = (profile) =>
  buildContext(DATA, normalizeConfig(configuration(profile)), OVERRIDES).members[0].panel
function compare(profile, cones) {
  const { seeds, sets } = JSON.parse(JSON.stringify(bases(profile, 0, cones)))
  assert.equal(seeds.length, cones.length)
  const m = profile.team[0]
  for (const [i, lightcone] of cones.entries()) {
    const test = validateProfile({ ...profile, team: [{ ...m, lightcone, coneSource: undefined }] }, catalog)
    const panel = expected(test)
    const actual = projectSheet(seeds[i], sets, m.relics.items)
    assert.deepEqual(Object.keys(actual).sort(), ['breakEffect', 'critRate', 'effectHitRate', 'hp', 'speed'])
    for (const [key, v] of Object.entries(actual)) {
      const value = panel[key === 'speed' ? 'spd' : key]
      assert.ok(
        Math.abs(v - value) < 1e-9,
        m.charId + ' ' + lightcone?.id + ' ' + key + ' ' + v + ' vs ' + value,
      )
    }
  }
}
test('local threshold math agrees with the raw engine across the roster, sets, levels and cone paths', () => {
  const planar = catalog.relics.filter((s) => s.kind !== 'cavern')
  const caverns = catalog.relics.filter((s) => s.kind === 'cavern')
  for (const [i, h] of catalog.characters.entries()) {
    const relics = structuredClone(p.team[i % 4].relics)
    for (const piece of relics.items)
      piece.setId = ['sphere', 'rope'].includes(piece.slot)
        ? planar[i % planar.length].id
        : caverns[i % caverns.length].id
    const same = catalog.lightcones.filter((l) => l.path === h.path)
    const m = {
      ...h.member,
      relics,
      eidolon: i % 7,
      level: 70 + (i % 11),
      inactiveTraces: [1, 4],
      statOverrides: i % 6 ? {} : { spd: 117.125, hp: 4123.25, critRate: 0, breakEffect: 1.99999 },
    }
    for (const ignoreConditions of [true, false])
      compare({ ...p, team: [m], options: { ...p.options, ignoreConditions } }, [
        null,
        { id: same[i % same.length].id, superimposition: 5, level: 56, ascension: 4 },
        { id: catalog.lightcones.find((l) => l.path !== h.path).id, superimposition: 1 },
      ])
  }
})
test('every cone uses its own base and any passive base speed adjustment when equipping mixed pairs', () => {
  for (const h of catalog.characters.filter((h, i, a) => a.findIndex((x) => x.path === h.path) === i)) {
    const profile = { ...p, team: [{ ...h.member, relics: p.team[0].relics }] }
    const cones = catalog.lightcones
      .filter((l) => l.path === h.path)
      .flatMap((l) => [1, 5].map((superimposition) => ({ id: l.id, superimposition })))
    for (let i = 0; i < cones.length; i += 128) compare(profile, cones.slice(i, i + 128))
  }
})
test('0.70996 fails the 71% floor in both the client screen and the ranking even when presented as 0.7100', () => {
  const profile = structuredClone(p)
  profile.team[0].statOverrides = { critRate: 0.70996, spd: 143.123456 }
  const { seeds, sets } = bases(profile, 0, [profile.team[0].lightcone])
  const sheet = projectSheet(seeds[0], sets, profile.team[0].relics.items)
  const row = rank(profile, 0, [profile.team[0]]).rows[0]
  assert.equal(row.critRate, 0.71)
  for (const values of [sheet, row]) {
    assert.equal(meets(values, { critRate: 0.71 }), false)
    assert.equal(meets(values, { critRate: 0.70996 }), true)
    assert.equal(meets(values, { speed: 143 }, { speed: 143.12345 }), false)
    assert.equal(meets(values, {}, { speed: 143.123456 }), true)
  }
})
