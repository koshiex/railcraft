import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { run, preview } from '../server/model.js'
import { setup, close } from '../test-support/battle.js'

// The out-of-combat sheet uses StarRailRes light_cone_ranks.properties.
// A duration on a different portion of the skill does not limit a sheet stat.
for (const [cone, id, stat, s1, s5] of [
  ['22003', 1408, 'hpPct', 0.12, 0.24],
  ['23040', 1407, 'hpPct', 0.3, 0.6],
  ['23047', 1410, 'effectHitRate', 0.4, 0.6],
]) {
  test(cone + ' adds its permanent stat to the sheet exactly once, including manual totals', () => {
    for (const superimposition of [1, 5]) {
      const gear = [{ lightcone: { id: cone, superimposition } }]
      const fight = setup([id], { gear })
      const ref = setup([id])
      const sheet = fight.ctx.members[0].panel
      close(sheet._bag[stat] - (ref.ctx.members[0].panel._bag[stat] ?? 0), superimposition === 1 ? s1 : s5)
      const key = stat === 'hpPct' ? 'hp' : stat
      close(fight.stats()[key], sheet[key])
      const total = key === 'hp' ? 8000 : 1.2
      const manual = setup([id], { gear, stats: [{ [key]: total }] })
      close(manual.stats()[key], total)
    }
  })
}

// Fribbels applies Gallagher E6 and the ERR portion of Until the Flowers
// Bloom Again to combat stats (Gallagher.ts, UntilTheFlowersBloomAgain.ts).
test('Gallagher E6 adds 20% Break Effect in combat only', () => {
  const { ctx, stats } = setup([1301], { gear: [{ eidolon: 6 }] })
  close(ctx.members[0].panel.breakEffect, 0.133)
  close(stats().breakEffect, 0.333)
})
test('23058 puts CRIT DMG on the sheet, ordinary and excess energy regeneration in combat', () => {
  for (const superimposition of [1, 5]) {
    const b = setup([1505], { gear: [{ lightcone: { id: '23058', superimposition } }] })
    const sheet = b.ctx.members[0].panel
    close(
      sheet._bag.critDmg - (setup([1505]).ctx.members[0].panel._bag.critDmg ?? 0),
      superimposition === 1 ? 0.6 : 1.2,
    )
    close(sheet.energyRegen, 0)
    close(b.stats().energyRegen, (superimposition === 1 ? 0.1 : 0.16) + 36 * 0.003)
  }
})

test('edit preview equals the simulated panel for every form and explains percentage and flat sources', () => {
  const slugs = new Set()
  for (const character of catalog.characters) {
    const p = { ...presets[0].profile, team: [character.member] }
    const view = preview(p, 0)
    assert.deepEqual(view.panel, run(p).panels[0], character.name)
    assert.deepEqual(view.equipped, view.panel)
    assert.match(character.guide, /^https:\/\/www\.prydwen\.gg\/star-rail\/characters\/[a-z0-9-]+\/$/)
    slugs.add(character.guide)
    for (const key of ['hp', 'atk', 'def', 'spd']) {
      const { base, percent, flat } = view.sources[key]
      assert.ok(Math.abs(base * (1 + percent) + flat - view.panel[key]) < 0.0001, character.name + ' ' + key)
    }
  }
  assert.equal(slugs.size, 94)
})
test('preview separates overridden values from the current gear after a change and rejects empty slots', () => {
  const p = structuredClone(presets[0].profile)
  const initial = preview(p, 0).equipped
  p.team[0].statOverrides = { spd: 211.25, atk: 2000 }
  p.team[0].lightcone = null
  const view = preview(p, 0)
  assert.equal(view.panel.spd, 211.25)
  assert.equal(view.panel.atk, 2000)
  assert.notEqual(view.equipped.atk, initial.atk)
  p.team[0].statOverrides = {}
  assert.deepEqual(view.equipped, run(p).panels[0])
  assert.throws(() => preview(p, 4))
})
