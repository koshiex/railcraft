import test from 'node:test'
import assert from 'node:assert/strict'
import { base, close, setup } from '../test-support/battle.js'
import { advance } from '../vendor/engine2/sim.js'
import { randomState, uniform, effectChance } from '../vendor/engine2/random.js'
import { attempt, trials } from '../server/trials.js'
import { run } from '../server/model.js'
import { catalog, makeMember, presets } from '../server/catalog.js'

test('transformation via a timer is recognised for Phainon and replay assumptions match the selected mode', () => {
  const phainon = run(presets[20].profile)
  assert.ok(!phainon.warnings.some((s) => s.includes('автоматическое усиление атак')))
  const profile = structuredClone(presets[0].profile)
  profile.team = [{ ...makeMember('1101'), eidolon: 1 }]
  assert.ok(run(profile).warnings.some((s) => s.includes('возврат очка навыка E1')))
  assert.ok(
    !attempt({ profile, seed: 1, index: 0 }).warnings.some((s) => s.includes('возврат очка навыка E1')),
  )
})

test('mode-specific notes disclose the actual implant, stake and guaranteed immunity policy', () => {
  const profile = structuredClone(presets[0].profile)
  profile.team = ['1006', '1001', '1304'].map((id) => makeMember(id))
  profile.options.ignoreConditions = false
  profile.options.techniques = true
  const notes = run(profile).warnings.join(' ')
  assert.match(notes, /первый отсутствующий тип/)
  assert.match(notes, /4 заряда/)
  assert.match(notes, /невосприимчив/)
  assert.doesNotMatch(notes, /успешной по всем/)
  const replay = attempt({ profile, seed: 77, index: 1 }).warnings.join(' ')
  assert.doesNotMatch(replay, /порядок.*фиксирован|4 заряда/i)
  assert.match(replay, /от 1 до 7/)
  assert.match(replay, /36%/)
})

function sampled(id, config = {}, index = 0) {
  const fight = setup([id], {
    ...config,
    options: { details: true, ignoreConditions: false, critMode: 'expected', ...config.options },
  })
  fight.st.rng = randomState(789, index)
  return fight
}

test('one random channel is independent of the number of intervening draws in another', () => {
  const a = { rng: randomState(157, 4) },
    b = { rng: randomState(157, 4) }
  for (let i = 0; i < 30; i++) {
    for (let j = 0; j <= i; j++) uniform(a, 'crit:1101')
    assert.equal(uniform(a, 'bronya:e1'), uniform(b, 'bronya:e1'))
  }
})

// https://honkai-star-rail.fandom.com/wiki/Effect_Hit_Rate
test('base chance scales with EHR, enemy Effect RES and a separate control resistance', () => {
  close(effectChance(0.65, 0.5, 0.4), 0.585)
  close(effectChance(0.65, 0.5, 0.4, 0.5), 0.2925)
  assert.equal(effectChance(0.65, 5, 0.4, 1), 0)
  assert.equal(effectChance(1.2, 5, 0.4), 1)
  close(effectChance(1, 0, 0.2, 0, 0.1), 0.9)
})

test('Dan Heng needs a real skill crit to slow, then checks resistance. His speed trace is a separate fixed 50%', () => {
  const outcomes = new Set()
  for (let index = 0; index < 36; index++) {
    const { cast, st, stats } = sampled(
      1002,
      { stats: [{ critRate: 0.3 }], enemy: { effectRes: 0, controlRes: 1 } },
      index,
    )
    const e = cast('skill')
    const crit = e.hits.some((h) => h.factors?.critCount > 0)
    const haste = stats().spd > 100
    close(st.enemy.spdCur, 20 * (crit ? 0.88 : 1))
    const speed = e.checks.find((check) => check.kind === 'dan:a4')
    assert.equal(speed.chance, 0.5)
    assert.equal(speed.success, haste)
    outcomes.add(JSON.stringify({ crit, haste }))
  }
  assert.equal(outcomes.size, 4)
  const { cast, st } = sampled(1002, { stats: [{ critRate: 1 }], enemy: { effectRes: 1 } })
  const e = cast('skill')
  assert.equal(st.enemy.spdCur, 20)
  assert.ok(e.checks.some((c) => c.kind === 'dan:slow' && c.chance === 0 && !c.success))
})

test('Gepard E1 raises the base chance of freeze to 100%. Total resistance cancels stuns', () => {
  for (const [eidolon, controlRes, chance] of [
    [0, 0, 0.65],
    [1, 0, 1],
    [1, 1, 0],
  ]) {
    const { cast, st } = sampled(1104, { gear: [{ eidolon }], enemy: { controlRes } })
    const e = cast('skill')
    const check = e.checks.find((c) => c.kind === 'gepard:freeze')
    assert.equal(check.chance, chance)
    assert.equal(!!st.custom[1104].freeze, check.success)
  }
})

test('Yanqing freeze and extra ice hits on a successful talent are not weighted by his chance twice', () => {
  const variants = new Set()
  for (let index = 0; index < 15; index++) {
    const { cast, st, ctx, logs } = sampled(
      1209,
      { stats: [{ effectHitRate: 1 }], enemy: { spd: 200, weak: ['Ice'] }, options: { critMode: 'never' } },
      index,
    )
    cast('skill')
    const fua = logs().find((e) => e.action === 'F')
    variants.add(!!fua)
    assert.equal(!!st.custom[1209].freeze, !!fua)
    if (!fua) continue
    close(fua.damage, base * (0.5 + 0.3))
    advance(st, ctx)
    const frozen = logs().find((e) => e.skillName === 'Заморозка')
    close(frozen.damage, base * 0.5)
  }
  assert.equal(variants.size, 2)
})

test('resistances flow from profiles into series, fail with 100% control resistance, and validate', () => {
  const profile = structuredClone(presets[0].profile)
  const m = makeMember('1001')
  // A neutral target, without Cocolia's innate immunity to Freeze.
  profile.enemy = structuredClone(catalog.enemies.at(-1))
  m.policy.ultMode = 'asap'
  m.policy.mode = 'basicOnly'
  m.statOverrides = { effectHitRate: 1 }
  profile.team = [m]
  profile.battle.startEnergyPct = 1
  profile.battle.cycles = 1
  profile.enemy.mode = 'locked'
  profile.enemy.spd = 100
  profile.enemy.count = 1
  profile.options.ignoreConditions = false
  profile.options.techniques = false
  profile.options.critMode = 'never'
  for (const controlRes of [0, 1]) {
    profile.enemy.controlRes = controlRes
    const a = attempt({ profile, seed: 15, index: 0 })
    const q = a.timeline.find((t) => t.action === 'Q')
    assert.equal(q.checks[0].success, controlRes === 0)
    assert.equal(
      a.timeline.some((e) => e.frozen),
      controlRes === 0,
    )
    const s = trials({ profile, seed: 15, iterations: 3 })
    assert.equal(s.totals[0], a.total)
  }
  profile.enemy.effectRes = 1.1
  assert.throws(() => trials({ profile, seed: 15, iterations: 3 }), /effectRes/)
})

test('Misha checks each bounce before damage with +60% hit rate, an extra 80% on the first hit, and E2', () => {
  const { cast } = sampled(1312, {
    stats: [{ effectHitRate: 0, critRate: 1 }],
    gear: [{ eidolon: 2 }],
    enemy: { effectRes: 0.4, controlRes: 0.5 },
  })
  const q = cast('ult')
  const freeze = q.checks.filter((c) => c.kind === 'misha:freeze')
  const shred = q.checks.filter((c) => c.kind === 'misha:e2')
  // E2 includes E1's extra bounce for the one target in the scenario.
  assert.equal(freeze.length, 4)
  assert.equal(shred.length, 4)
  close(freeze[0].chance, 0.48)
  close(freeze[1].chance, 0.096)
  close(shred[0].chance, 0.2304)
  for (const [i, hit] of q.hits.entries()) {
    close(hit.factors.critDmg, freeze.slice(0, i + 1).some((c) => c.success) ? 0.8 : 0.5)
    close(hit.factors.def, shred.slice(0, i + 1).some((c) => c.success) ? 1 / 1.84 : 0.5)
  }
})
test('March 7th receives E1 energy per frozen target, primary controls the shared turn', () => {
  const results = new Set()
  for (let index = 0; index < 18; index++) {
    const { cast, st, ctx, logs } = sampled(
      1001,
      { gear: [{ eidolon: 1 }], enemy: { count: 5, spd: 180 }, options: { critMode: 'never' } },
      index,
    )
    const q = cast('ult')
    const successes = q.checks.filter((c) => c.success).length
    assert.equal(q.checks.length, 5)
    assert.ok(q.checks.every((c) => c.chance === 0.65))
    close(st.units[0].energy, 5 + 6 * successes)
    advance(st, ctx)
    close(logs().find((e) => e.skillName === 'Заморозка')?.damage ?? 0, 0.6 * base * successes)
    results.add(successes)
  }
  assert.ok(results.size >= 3)
})
test('a resisted effect RES reduction leaves the next fixed Ratio proc at 40%', () => {
  const { cast } = sampled(1305, { enemy: { effectRes: 1 } })
  for (let i = 0; i < 2; i++) {
    const e = cast('skill')
    assert.deepEqual(
      e.checks.map((c) => c.chance),
      [0, 0.4],
    )
    assert.equal(e.checks[0].success, false)
  }
})
