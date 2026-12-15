import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { makeMember, presets } from '../server/catalog.js'
import { attempt, trials } from '../server/trials.js'
import { run } from '../server/model.js'
import { fractions, splitAttack } from '../vendor/engine2/hit-splits.js'

test('every registered split matches a live ability and conserves damage, targets, and bar on an intact enemy', () => {
  for (const [id, slots] of Object.entries(fractions)) {
    const { st, ctx } = setup([id], { enemy: { allowBreak: true, count: 3, toughness: 3000 } })
    for (const [slot, weights] of Object.entries(slots)) {
      const original = ctx.members[0].skills[slot]
      const result = splitAttack(st, ctx, 0, original)
      const label = id + ' ' + slot
      assert.equal(
        weights.reduce((a, b) => a + b, 0),
        100,
        label,
      )
      assert.equal(result.toughness.parts.length, weights.length, label)
      const parts = result.toughness.parts
      for (const prop of ['main', 'adjacent', 'aoe'])
        close(
          parts.reduce((n, x) => n + x[prop], 0),
          original.toughness[prop] ?? 0,
        )
      for (const hit of original.hits.filter((h) => !h.trigger && h.dmgType !== 'dot')) {
        const split = parts.flatMap((x) => x.hits.filter((h) => h.idx === hit.idx))
        for (const field of ['mult', 'extraMult'])
          close(
            split.reduce((n, x) => n + (x[field] ?? 0), 0),
            hit[field] ?? 0,
          )
      }
    }
  }
})

// https://honkai-star-rail.fandom.com/wiki/Seele, Novaflare 4.2
test('Seele deals only her first 20% against the intact bar when exactly four displayed points remain', () => {
  const { cast, st } = setup([1102], { enemy: { allowBreak: true, weak: ['Quantum'], toughness: 12 } })
  const event = cast('skill')
  const direct = event.hits.filter((h) => h.type === 'skill')
  assert.deepEqual(
    direct.map((h) => h.factors.toughness),
    [0.9, 1, 1, 1],
  )
  assert.equal(st.enemy.breaks, 1)
  close(
    direct.reduce((n, h) => n + h.dmg, 0),
    1000 * 3.6 * 0.5 * (0.2 * 0.9 + 0.8),
  )
  close(event.toughnessReduced, 12)
  close(st.units[0].energy, 30)
})
test('Dan Heng skill scores exactly four independent critical rolls and can slow after any one', () => {
  const profile = structuredClone(presets[0].profile)
  const m = makeMember('1002')
  Object.assign(m, {
    relics: null,
    lightcone: null,
    statOverrides: { critRate: 0.3, critDmg: 1, spd: 100, atk: 1000, elementDmg: 0 },
  })
  Object.assign(m.policy, { mode: 'skillFirst', ultMode: 'off' })
  profile.team = [m]
  Object.assign(profile.enemy, { mode: 'locked', level: 80, spd: 75 })
  profile.enemy.res.Wind = 0
  profile.battle.cycles = 1
  Object.assign(profile.options, { critMode: 'expected', techniques: false, ignoreConditions: false })
  const base = run(profile)
  const hit = base.timeline.find((e) => e.action === 'E').hits[0]
  assert.deepEqual(hit.factors.critWeights, [0.3, 0.15, 0.15, 0.4])
  assert.equal(base.critSample.groups, 4)
  const s = trials({ profile, seed: 901, iterations: 512 })
  const fixed = 1000 * 0.5 * 0.9 * 2.6
  const success = s.totals.filter((n) => n > fixed).length / 512
  assert.ok(Math.abs(success - (1 - 0.7 ** 4)) < 0.05, String(success))
  for (const index of [s.minimum, s.maximum]) {
    const a = attempt({ profile, seed: s.seed, index })
    const e = a.timeline.find((x) => x.action === 'E')
    assert.equal(
      e.checks.some((c) => c.kind === 'dan:slow' && c.success),
      a.total > fixed,
    )
  }
})

test('Jing Yuan checks three hits per target independently, without multiplying team damage', () => {
  const { cast } = setup([1204], {
    enemy: { count: 3 },
    options: { critMode: 'expected' },
    stats: [{ critRate: 0.25, critDmg: 0.5 }],
  })
  const e = cast('skill')
  const factors = e.hits[0].factors
  assert.equal(factors.critWeights.length, 9)
  close(
    factors.critWeights.reduce((s, n) => s + n, 0),
    1,
  )
  close(e.damage, 3 * factors.base * factors.crit * factors.bonus * 0.5 * 0.9)
})
test('Swordplay gains a stack after each Dan Heng hit, preserving the corresponding crit weights', () => {
  const { cast } = setup([1002], { gear: [{ lightcone: { id: '21010', superimposition: 1 } }] })
  const h = cast('skill').hits[0]
  const expected = [0.3, 0.15 * 1.08, 0.15 * 1.16, 0.4 * 1.24]
  const bonus = expected.reduce((n, t) => n + t, 0)
  close(h.factors.bonus, bonus)
  for (const [i, v] of expected.entries()) close(h.factors.critWeights[i], v / bonus)
  close(cast('ult').hits[0].factors.bonus, 1.32)
})

test('Firefly enhanced skill splits both the ATK multiplier and Break Effect conversion, without duplication', () => {
  const runWith = (allowBreak) =>
    setup([1310], {
      enemy: { weak: ['Fire'], toughness: 1500, allowBreak, count: 3 },
      stats: [{ breakEffect: 1, atk: 1000 }],
    }).cast('enhancedSkill')
  const fixed = runWith(false)
  const normal = runWith(true)
  close(normal.damage, fixed.damage)
  assert.equal(fixed.hits[0].factors.critWeights.length, 5)
  assert.equal(fixed.hits[1].factors.critWeights.length, 10)
})
