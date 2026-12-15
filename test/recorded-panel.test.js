// 17173, 2026-04-01. Lock the visible combat stats independently of
// the damage overlay. This is a family of possible builds, not the player's save.
// https://i.17173cdn.com/2fhnvk/YWxqaGBf/cms3/AVkeHjbtvdlyEbj.jpg
// https://i.17173cdn.com/2fhnvk/YWxqaGBf/cms3/qjqgcJbtvdlyEbn.jpg
import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultMember } from '../vendor/engine2/index.js'
import { hookApi } from '../vendor/engine2/sim.js'
import { gainJoke, runMoment } from '../vendor/engine2/overrides/_elation.js'
import { arena } from '../server/measurements.js'
import { SLOTS, subValue, validateItems } from '../shared/inventory.js'
import { catalog } from '../server/catalog.js'

// The image displays 54.3%, 127.4%, etc. in combat. ATK and DEF are
// not shown. Vary only these affixes while preserving eight rolls per piece.
const visible = [4140, 543, 1274, 226, 0, 1244, 190, 311, 1200]
const main = ['hp', 'atk', 'hpPct', 'spd', 'defPct', 'energyRegen']
function build(head, hands, rope) {
  const distribution = [
    { spd: [3, 4], ...head, hpPct: [2, 2], critRate: [2, 3] },
    { spd: [3, 4], ...hands, effectRes: [2, 2], critRate: [2, 4] },
    { spd: [2, 3], hp: [1, 1], effectRes: [3, 3], breakEffect: [2, 1] },
    { def: [1, 1], hpPct: [3, 3], effectRes: [2, 2], breakEffect: [2, 2] },
    { spd: [2, 3], critDmg: [1, 1], effectRes: [1, 1], effectHitRate: [4, 3] },
    { spd: [2, 3], critDmg: [2, 2], effectHitRate: [1, 1], ...rope },
  ]
  const items = distribution.map((sub, i) => ({
    id: 'scenario-' + i,
    slot: SLOTS[i],
    setId: i < 4 ? '130' : '308',
    rarity: 5,
    level: 15,
    main: main[i],
    subStats: Object.fromEntries(Object.entries(sub).map(([k, [n, step]]) => [k, subValue(k, n, step)])),
    owner: null,
    locked: false,
  }))
  assert.ok(validateItems(items, catalog))
  return {
    ...defaultMember('1502'),
    lightcone: { id: '21064', level: 80, superimposition: 5 },
    relics: { items },
    policy: { mode: 'basicOnly', ultMode: 'off' },
  }
}
function measure(member) {
  const field = arena(
    [member],
    { level: 76, res: { Physical: 0.2 } },
    { critMode: 'always', ignoreConditions: false },
  )
  const a = hookApi(field.state, field.ctx, 0)
  gainJoke(a, 2)
  runMoment(a)
  // Weakened affects the ordinary hits, not the Elation talent.
  a.addBuff({ stat: 'finalBonus_basic', value: -0.2, key: 'fixture:weakened' })
  const x = a.stats()
  const rates = [
    x.critRate,
    x.critDmg,
    x.breakEffect,
    x.outgoingHeal,
    1 + x.energyRegen,
    x.effectHitRate,
    x.effectRes,
    x.elation,
  ]
  assert.deepEqual([Math.floor(x.hp), ...rates.map((v) => Math.floor(v * 1000 + 1e-8))], visible)
  const { hits } = field.cast()
  const talent = hits.find((h) => h.type === 'elation')
  const ordinary = hits.find((h) => h.type === 'basic')
  assert.deepEqual(ordinary.factors.critWeights, [0.25, 0.25, 0.25, 0.25])
  assert.equal(ordinary.factors.final, 0.8)
  assert.equal(talent.factors.final, 1)
  return {
    atk: x.atk,
    cd: x.critDmg,
    talent: talent.dmg,
    crit: ordinary.dmg / 4,
    twoCrit: talent.dmg + (ordinary.dmg / 2) * (1 + 1 / (1 + x.critDmg)),
  }
}
test('Yao Guang visible panel permits 16 legal builds with the same Elation hit and different Basic ATK damage', () => {
  const values = new Set()
  for (let rolls = 0; rolls <= 36; rolls++)
    for (let steps = 0; steps <= rolls * 2; steps++) {
      const v = 1.1 + (8 * rolls + steps) * 0.00648
      if (Math.floor(v * 1000 + 1e-8) === 1274) values.add(v)
    }
  assert.deepEqual([...values], [1.27496])
  const builds = []
  for (let h = 0; h < 3; h++)
    for (let g = 0; g < 3; g++) builds.push(build({ atk: [1, h] }, { atkPct: [1, g] }, { defPct: [3, 3] }))
  for (let r = 0; r < 7; r++) builds.push(build({ def: [1, 1] }, { def: [1, 1] }, { atk: [3, r] }))
  const measured = builds.map(measure)
  assert.equal(new Set(measured.map((x) => x.atk)).size, 16)
  const expected = (0.2 * 7535.107 * 2.2 * (1 + 10 / 242) * (1 + 1.27496) * 1.26 * 0.8 * 0.9 * 100) / 196
  for (const row of measured) {
    assert.ok(Math.abs(row.cd - 1.27496) < 1e-8)
    assert.ok(Math.abs(row.talent - expected) < 1e-6)
    assert.equal(Math.floor(row.talent), 3635)
  }
  const match = measured.filter((x) => Math.floor(x.crit) === 235)
  assert.equal(match.length, 7)
  const both = match.filter((x) => Math.floor(x.twoCrit) === 4313)
  assert.equal(both.length, 2)
  for (const [i, v] of both.entries())
    assert.ok(Math.abs(v.twoCrit - catalog.observations[1].alternative.values[i]) < 1e-5)
})
