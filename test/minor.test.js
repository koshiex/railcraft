import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { preview, run } from '../server/model.js'
import { parseInventory } from '../shared/inventory.js'
import { parseShowcase } from '../shared/showcase.js'
import { validateProfile } from '../shared/schema.js'
import { avatar, output } from '../test-support/showcase.js'
import { DATA } from '../vendor/engine2/index.js'
import { close } from '../test-support/battle.js'

test('ten individual nodes reconstruct each published Lv. 80 trace total, including Novaflare kits', () => {
  for (const h of catalog.characters) {
    const total = {}
    assert.equal(h.minor.length, 10, h.name)
    for (const [stat, value] of h.minor) total[stat] = (total[stat] ?? 0) + value
    for (const [stat, value] of Object.entries(DATA.characters[h.id].traceStats)) close(total[stat], value)
    assert.deepEqual(Object.keys(total).sort(), Object.keys(DATA.characters[h.id].traceStats).sort())
  }
})
test('locked ATK and Lightning nodes in a Kel-Z file change both the panel and actual attacks', () => {
  const file = {
    relics: [],
    characters: [
      {
        id: '1202',
        skills: { basic: 6, skill: 10, ult: 10, talent: 10 },
        level: 80,
        eidolon: 0,
        traces: { stat_4: false, stat_10: false },
      },
    ],
  }
  const [unit] = parseInventory(file, catalog).characters
  assert.deepEqual(unit.inactiveTraces, [4, 10])
  const p = structuredClone(presets[0].profile)
  const m = makeMember('1202')
  m.policy.mode = 'basicOnly'
  m.policy.ultMode = 'off'
  m.relics = null
  m.lightcone = null
  p.team = [m]
  const before = preview(p, 0),
    total = run(p).total
  p.team[0] = { ...m, ...unit }
  const after = preview(p, 0),
    r = run(p)
  close(before.panel.atk - after.panel.atk, 0.08 * before.sources.atk.base)
  close(before.panel.elementDmg - after.panel.elementDmg, 0.032)
  assert.equal(after.panel.atk, r.panels[0].atk)
  assert.ok(r.total < total)
  assert.deepEqual(validateProfile(JSON.parse(JSON.stringify(p)), catalog), p)
})
test('Enka decodes the last three digits even with an enhanced avatar, handles zero or missing nodes', () => {
  const a = avatar(1102, true)
  a.skillTreeList = a.skillTreeList.filter((n) => n.pointId % 1000 !== 206)
  a.skillTreeList.find((n) => n.pointId % 1000 === 210).level = 0
  const [c] = parseShowcase(output(a), catalog).characters
  assert.deepEqual(c.inactiveTraces, [6, 10])
})
test('bad node indices cannot delete random stats or double subtract one bonus', () => {
  for (const inactiveTraces of [[0], [11], [-1], [10, 10], [2.1], ['3'], null]) {
    const p = structuredClone(presets[0].profile)
    p.team[0].inactiveTraces = inactiveTraces
    assert.throws(() => validateProfile(p, catalog))
  }
})
