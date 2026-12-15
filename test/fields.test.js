import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, hookApi, cloneState } from '../vendor/engine2/sim.js'
import { dismiss, summon, memoAction } from '../vendor/engine2/overrides/_memory.js'
import { recipientDebuffs } from '../vendor/engine2/equipment.js'

const love = (superimposition = 1) => ({ lightcone: { id: '23052', level: 80, superimposition } })
const foe = (maxHp) => ({
  name: 'Fixture',
  level: 80,
  spd: 50,
  toughness: 240,
  weak: [],
  res: { Ice: 0, Thunder: 0, Quantum: 0 },
  maxHp,
})
const waves = { ...foe(1), defeatAll: true, nextWave: { mode: 'normal', foes: [foe(1e8), foe(1e8)] } }
const vuln = (st, p = 0) =>
  recipientDebuffs(st, p)
    .filter((x) => x.stat === 'vuln')
    .reduce((n, b) => n + b.value * b.stacks, 0)
const help = (a) => memoAction(a, 'Help', [], 0, {}, 'help')
const attack = (a) => memoAction(a, 'Hit', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'trouble')

// https://www.prydwen.gg/star-rail/light-cones/this-love-forever
test('Mem keeps the same Blank and Verse against the next wave. A new spirit starts empty', () => {
  const { ctx, st, stats } = setup([8007, 1105], {
    gear: [love()],
    enemy: waves,
    stats: [{ spd: 50 }, { spd: 200 }],
  })
  const api = () => hookApi(st, ctx, 0)
  summon(api(), 'mem', 1)
  help(api())
  close(vuln(st), 0.1)
  const other = cloneState(st)
  attack(api())
  close(vuln(other), 0.1)
  close(stats(1).critDmg, 0.5 + 0.16 * 1.6)
  advance(st, ctx)
  assert.ok(st.transition)
  close(vuln(st), 0.16)
  close(vuln(st, 1), 0.16)
  dismiss(api())
  close(vuln(st), 0)
  close(stats(1).critDmg, 0.5)
  summon(api(), 'mem', 1)
  attack(api())
  close(stats(1).critDmg, 0.5 + 0.16)
  close(vuln(st), 0)
})

test('Ica healing is a response to HP loss, not an ally-targeted memosprite action. Verse ends with Ica', () => {
  const { ctx, st, stats, cast } = setup([1409, 1105], { gear: [love()], startHpPct: [0.5, 0.5] })
  cast('ult')
  close(vuln(st), 0)
  close(stats(1).critDmg, 0.5 + 0.16)
  dismiss(hookApi(st, ctx, 0))
  close(stats(1).critDmg, 0.5)
})

test('Demiurge and Mem hold two distinct 23052 effects. The same source refreshes rather than duplicating', () => {
  const { ctx, st, stats, cast } = setup([1415, 8007, 1105], { gear: [love(), love(5)] })
  st.units[0].energy = 24
  cast('ult')
  close(vuln(st), 0.1)
  const mem = hookApi(st, ctx, 1)
  summon(mem, 'mem', 1)
  help(mem)
  help(mem)
  close(vuln(st), 0.1 + 0.18)
  attack(mem)
  close(vuln(st), 0.1 + 0.18 * 1.8)
  cast('ult')
  close(vuln(st), 0.16 + 0.18 * 1.8)
  close(stats(2).critDmg, 0.5 + 0.16 * 1.6 + 0.28 * 1.8)
  dismiss(mem)
  close(vuln(st), 0.16)
  close(stats(2).critDmg, 0.5 + 0.16 * 1.6)
})

// https://www.prydwen.gg/star-rail/characters/tribbie/
test('A Tribbie zone crosses waves, covers every foe and expires on her second turn', () => {
  const { st, ctx, cast, act } = setup([1403, 1105], {
    enemy: waves,
    stats: [{ spd: 200 }, { spd: 50 }],
    policy: [{ mode: 'basicOnly' }],
  })
  const entry = cast('ult')
  close(entry.hits[0].factors.vulnerability, 1.3)
  advance(st, ctx)
  assert.ok(st.transition)
  assert.equal(st.pending.unit, 0)
  close(vuln(st), 0.3)
  close(vuln(st, 1), 0.3)
  const before = st.byType.additional ?? 0
  act()
  assert.ok(st.byType.additional > before)
  advance(st, ctx)
  assert.equal(st.pending.unit, 0)
  close(vuln(st), 0)
  const after = st.byType.additional
  act()
  close(st.byType.additional, after)
})

for (const enemy of [
  { ...foe(1), defeatAll: true, count: 2, sides: [foe(1e9)] },
  { ...foe(200), reinforcements: { goal: 10, energy: 5 } },
]) {
  test('Tribbie stays active on a new main target · ' + (enemy.defeatAll ? 'promotion' : 'refill'), () => {
    const { cast, st } = setup([1403, 1105], { enemy, stats: [{}, { atk: 100 }] })
    cast('ult')
    close(vuln(st), 0.3)
    const before = st.byType.additional ?? 0
    cast('basic', 1)
    assert.ok(st.byType.additional > before)
    close(vuln(st), 0.3)
  })
}

test('Refreshing an active Tribbie Zone extends its duration without another debuff for Acheron', () => {
  const { st, cast, act, ctx } = setup([1403, 1308], {
    stats: [{ spd: 200 }, { spd: 40 }],
    policy: [{ mode: 'basicOnly' }],
  })
  const dreams = () => st.custom[1308].dreams
  cast('ult')
  assert.equal(dreams(), 6)
  act()
  cast('ult')
  assert.equal(dreams(), 6)
  close(vuln(st), 0.3)
  act()
  advance(st, ctx)
  close(vuln(st), 0)
  cast('ult')
  assert.equal(dreams(), 7)
})
