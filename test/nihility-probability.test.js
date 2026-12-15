import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, castSkill, initialState, logToArray, startBattle } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { countDebuffs } from '../vendor/engine2/equipment.js'
import { makeMember, presets } from '../server/catalog.js'
import { attempt, trials } from '../server/trials.js'

// Reuse a prepared kit, but create a fresh battle for each independent
// sample. Install the seed BEFORE techniques and any initial effects.
function scenario(ids, opts = {}) {
  const { ctx } = setup(ids, {
    ...opts,
    stats: ids.map((_, i) => ({ effectHitRate: 0, energyRegen: 0, ...opts.stats?.[i] })),
    options: { ignoreConditions: false, details: true, ...opts.options },
  })
  return (index = 0) => {
    const st = initialState(ctx)
    if (index !== null) st.rng = randomState(7351, index)
    startBattle(st, ctx)
    const cast = (i, slot) =>
      castSkill(st, ctx, i, ctx.members[i].skills[slot], { basic: 'A', skill: 'E', ult: 'Q' }[slot])
    const buff = (key) => st.enemy.debuffs.find((b) => b.key === key)
    const rows = () => logToArray(st.log)
    const tick = () => advance(st, ctx)
    return { st, cast, buff, rows, tick }
  }
}
const lc = (id) => ({ lightcone: { id: String(id), level: 80, superimposition: 1 } })

// https://hsr.keqingmains.com/pela/
// https://hsr.keqingmains.com/acheron/
test('Pela E4 and Exposed can fail while Acheron’s signature and own Skill still supply independent Dreams', () => {
  const init = scenario([1308, 1106], { gear: [lc(23024), { eidolon: 4 }], enemy: { effectRes: 1 } })
  const { st, cast } = init()
  const skill = cast(1, 'skill')
  const q = cast(1, 'ult')
  for (const entry of [skill, q]) {
    assert.equal(entry.checks[0].chance, 0)
    assert.equal(entry.checks[0].success, false)
  }
  assert.equal(st.units[1].energy, 5)
  assert.equal(st.units[0].energy, 5)
  assert.equal(countDebuffs(st), 0)
  cast(0, 'basic')
  cast(0, 'skill')
  assert.equal(st.units[0].energy, 8)
  const fixed = init(null)
  fixed.cast(1, 'skill')
  fixed.cast(1, 'ult')
  assert.equal(fixed.st.units[0].energy, 7)
  assert.equal(fixed.st.units[1].energy, 15)
})

test('Pela rolls Exposed per target. Only a successful target can receive a Knot, and Talent refunds once', () => {
  const init = scenario([1308, 1106], {
    enemy: { effectRes: 0.4, count: 3 },
    gear: [{}, { relics: { set4: '117' } }],
  })
  const seen = new Set(),
    starts = new Set()
  for (let i = 0; i < 160; i++) {
    const { st, cast } = init(i)
    const knots = st.custom[1308].knots.slice()
    const start = knots.indexOf(5)
    assert.ok(start >= 0)
    starts.add(start)
    const q = cast(1, 'ult')
    assert.equal(q.checks.length, 3)
    q.checks.forEach((c) => close(c.chance, 0.66)) // includes own +10% EHR
    const success = q.checks.map((c) => c.success)
    seen.add(success.join())
    const target = success[start] ? start : success.indexOf(true)
    if (target >= 0) knots[target]++
    assert.deepEqual(st.custom[1308].knots, knots)
    assert.equal(st.units[1].energy, target >= 0 ? 15 : 5)
    assert.equal(
      st.units[1].buffs.some((b) => b.key === 'pioneer'),
      target >= 0,
    )
    assert.equal(countDebuffs(st), Number(success[0]))
  }
  assert.equal(seen.size, 8)
  assert.equal(starts.size, 3)
})

// https://www.prydwen.gg/star-rail/characters/dr-ratio
test('Dr. Ratio’s technique can be resisted without a control check. The follow-up chance is fixed', () => {
  const init = scenario([1305], {
    options: { techniques: true },
    enemy: { effectRes: 0.4, controlRes: 1 },
  })
  const seen = new Set()
  for (let i = 0; i < 32; i++) {
    const { st, cast, rows } = init(i)
    const before = st.enemy.spdCur < 20
    seen.add(before)
    const opening = rows().find((e) => e.checks?.length)
    close(opening.checks[0].chance, 0.6)
    assert.equal(opening.checks[0].success, before)
    const first = cast(0, 'skill')
    const [res, talent] = first.checks
    close(res.chance, 0.6)
    close(talent.chance, before ? 0.6 : 0.4)
    const second = cast(0, 'skill')
    close(second.checks[0].chance, res.success ? 0.7 : 0.6)
    close(second.checks[1].chance, 0.4 + 0.2 * (Number(before) + Number(res.success)))
  }
  assert.equal(seen.size, 2)
})

test('A successful Ratio trace helps Pela reach the 40% Effect RES threshold and her debuff changes his next chance', () => {
  const init = scenario([1305, 1106], {
    stats: [{ effectHitRate: 0.6 }, { effectHitRate: 0.35 }],
    enemy: { effectRes: 0.4 },
  })
  const { cast } = init()
  close(cast(0, 'skill').checks[1].chance, 0.4)
  close(cast(1, 'ult').checks[0].chance, 1) // 1.45 × (1 − 0.4 + 0.1)
  close(cast(0, 'skill').checks[1].chance, 0.8)
  const unaided = init()
  close(unaided.cast(1, 'ult').checks[0].chance, 0.87)
})

// https://hsr.keqingmains.com/q/jiaoqiu-quickguide/
// A resisted application at enemy turn start does NOT consume a charge.
test('Jiaoqiu’s 60% field at 140% EHR has 86.4% real chance on each enemy. Failed rolls save charges', () => {
  const init = scenario([1308, 1218], {
    stats: [{}, { effectHitRate: 1.4 }],
    enemy: { count: 3, effectRes: 0.4, spd: 150 },
  })
  const counts = new Set()
  for (let i = 0; i < 64; i++) {
    const { st, cast, rows, tick } = init(i)
    cast(1, 'ult')
    const knots = st.custom[1308].knots.slice()
    assert.ok(knots.includes(6))
    tick()
    const enemy = rows().find((r) => r.action === 'enemy')
    assert.equal(enemy.checks.length, 3)
    const success = enemy.checks.map((c) => Number(c.success))
    for (const c of enemy.checks) close(c.chance, 0.864)
    const applied = success.reduce((a, b) => a + b, 0)
    counts.add(applied)
    assert.equal(st.custom[1218].charges, 6 - applied)
    assert.equal(st.units[0].energy, 6 + applied)
    assert.deepEqual(
      st.custom[1308].knots,
      knots.map((n, j) => n + success[j]),
    )
  }
  assert.ok(counts.has(3) && counts.has(2))
  const immune = scenario([1308, 1218], { enemy: { effectRes: 1, spd: 150 } })()
  immune.cast(1, 'ult')
  immune.tick()
  assert.equal(immune.st.custom[1218].charges, 6)
  assert.equal(immune.st.enemy.dots.length, 0)
  assert.equal(immune.st.units[0].energy, 6) // The Zone itself is unconditional.
})

test('Jiaoqiu rolls Skill and Talent separately. A secondary-only Burn cannot benefit the main target', () => {
  const init = scenario([1308, 1218], { enemy: { count: 3, effectRes: 0.5, spd: 150 } })
  const cases = new Set()
  for (let i = 0; i < 96; i++) {
    const { st, cast, tick, buff } = init(i)
    const skill = cast(1, 'skill')
    assert.equal(skill.checks.length, 4)
    const [a, b, left, right] = skill.checks.map((c) => Number(c.success))
    const stacks = [a + b, left, right]
    cases.add(stacks.join())
    for (const j of [0, 1, 2])
      assert.equal(st.enemy.dots.find((d) => d.position === j)?.stacks ?? 0, stacks[j])
    assert.equal(!!buff('jq:ash'), !!stacks[0])
    assert.equal(st.units[0].energy, stacks.some(Boolean) ? 6 : 5)
    tick()
    const multipliers = stacks.reduce((sum, n) => sum + (n ? 1.15 + 0.05 * (n - 1) : 0), 0)
    close(st.byType.dot, 450 * 1.8 * multipliers)
  }
  assert.ok(cases.has('0,0,1') && cases.has('2,0,0') && cases.has('1,1,1'))
})

test('Those Many Springs makes two checks. Unarmored can survive a failed upgrade and Cornered cannot refresh', () => {
  const init = scenario([1218], {
    gear: [lc(23029)],
    stats: [{ effectHitRate: 0.7 }],
    enemy: { effectRes: 0.4 },
  })
  const results = new Set()
  for (let i = 0; i < 64; i++) {
    const { cast, buff, st } = init(i)
    const basic = cast(0, 'basic')
    const [talent, first, second] = basic.checks
    assert.equal(talent.chance, 1)
    close(first.chance, 0.612)
    assert.equal(!!second, first.success)
    if (second) close(second.chance, 0.612)
    const value = second?.success ? 0.24 : first.success ? 0.1 : 0
    results.add(value)
    close(basic.hits[0].factors.vulnerability, 1.15)
    close((buff('jq:cornered')?.value ?? 0) + (buff('jq:unarmored')?.value ?? 0), value)
    assert.equal(countDebuffs(st), value ? 2 : 1)
    if (second?.success) assert.equal(cast(0, 'basic').checks.length, 1)
  }
  assert.equal(results.size, 3)
})

// https://www.prydwen.gg/star-rail/characters/welt
test('Welt checks each 75% Slow independently. Only subsequent hits gain Talent damage and E2 energy', () => {
  const init = scenario([1308, 1004], {
    gear: [{}, { eidolon: 2 }],
    enemy: { effectRes: 0.4, controlRes: 1 },
  })
  const seen = new Set()
  for (let i = 0; i < 128; i++) {
    const { st, cast } = init(i)
    const skill = cast(1, 'skill')
    assert.equal(skill.checks.length, 5)
    for (const c of skill.checks) close(c.chance, 0.45)
    const first = skill.checks.findIndex((c) => c.success)
    seen.add(first)
    const procs = first < 0 ? 0 : 4 - first
    close(skill.damage, 450 * (0.72 * 5 + 0.72 * 1.2 + procs))
    assert.equal(st.units[1].energy, 60 + 3 * procs)
    assert.equal(st.units[0].energy, 5 + Number(first >= 0))
    close(st.enemy.spdCur, first < 0 ? 20 : 18)
  }
  assert.equal(seen.size, 6)
})

test('Welt’s Imprisonment tests control resistance. Weightless is guaranteed, independent of control immunity', () => {
  for (const controlRes of [0, 0.5, 1]) {
    const { st, cast, rows, buff } = scenario([1004], {
      options: { techniques: true },
      enemy: { controlRes, effectRes: 0.4 },
    })()
    const opening = rows().find((e) => e.checks?.length)
    close(opening.checks[0].chance, 0.6 * (1 - controlRes))
    const q = cast(0, 'ult')
    close(q.checks[0].chance, 0.6 * (1 - controlRes))
    assert.ok(buff('welt:weightless'))
    if (controlRes === 1) {
      assert.equal(buff('welt:prison'), undefined)
      close(st.enemy.spdCur, 19)
      close(st.enemy.nextAv, 10000 / 19)
    }
  }
})

test('Enemy-specific Imprisonment resistance overrides generic control. Immunity persists in the baseline', () => {
  const init = (imprisonment) =>
    scenario([1004], {
      options: { techniques: true },
      enemy: { effectRes: 0.4, controlRes: 0.5, statusRes: { imprisonment } },
    })
  for (const resistance of [0, 0.75, 1]) {
    const { cast, rows } = init(resistance)()
    const expected = 0.6 * (1 - resistance)
    close(rows().find((e) => e.checks?.length).checks[0].chance, expected)
    close(cast(0, 'ult').checks[0].chance, expected)
    close(cast(0, 'skill').checks[0].chance, 0.45)
  }
  const { cast, buff } = init(1)(null)
  assert.equal(buff('welt:prison'), undefined)
  cast(0, 'ult')
  assert.equal(buff('welt:prison'), undefined)
  assert.ok(buff('welt:weightless'))
})

// https://www.prydwen.gg/star-rail/characters/silver-wolf
test('Novaflare Silver Wolf rolls implant, All-Type RES and Bug independently, granting at most one Dream', () => {
  const init = scenario([1308, 1006], { enemy: { effectRes: 0.4, controlRes: 1 } })
  const outcomes = new Set(),
    types = new Set()
  for (let i = 0; i < 128; i++) {
    const { cast, buff, st } = init(i)
    const e = cast(1, 'skill')
    assert.equal(e.checks.length, 3)
    const [implant, all, bug] = e.checks
    close(implant.chance, 0.72)
    close(all.chance, 0.6)
    close(bug.chance, 0.6)
    assert.equal(!!buff('wolf:weak'), implant.success)
    assert.equal(!!buff('wolf:type'), implant.success)
    assert.equal(!!buff('wolf:res'), all.success)
    const active = st.enemy.debuffs.find((d) => d.key.startsWith('wolf:bug:'))
    assert.equal(!!active, bug.success)
    if (active) types.add(active.stat)
    const applied = e.checks.filter((c) => c.success).length
    assert.equal(countDebuffs(st), applied)
    assert.equal(st.units[0].energy, 5 + Number(applied > 0))
    outcomes.add(e.checks.map((c) => c.success).join())
  }
  assert.equal(outcomes.size, 8)
  assert.equal(types.size, 3)
})

// https://www.taptap.cn/moment/690994511572108605
test('When the first ally’s weakness is native, Silver Wolf chooses another available type and replaces her old implant', () => {
  const init = scenario([1308, 1305, 1004, 1006], { enemy: { weak: ['Thunder'] } })
  const choices = new Set()
  for (let i = 0; i < 64; i++) {
    const { cast, buff, st } = init(i)
    cast(3, 'skill')
    const first = buff('wolf:weak').stat
    cast(3, 'skill')
    const second = buff('wolf:weak').stat
    assert.equal(buff('wolf:type').stat, second.replace('weak_', 'resShred_'))
    assert.equal(st.enemy.debuffs.filter((b) => b.stat.startsWith('weak_')).length, 1)
    choices.add(first + '-' + second)
  }
  assert.deepEqual(
    choices,
    new Set([
      'weak_Imaginary-weak_Imaginary',
      'weak_Imaginary-weak_Quantum',
      'weak_Quantum-weak_Imaginary',
      'weak_Quantum-weak_Quantum',
    ]),
  )
  const fixed = init(null)
  fixed.cast(3, 'skill')
  assert.equal(fixed.buff('wolf:weak').stat, 'weak_Imaginary')
})

test('Silver Wolf E2 can give a Dream on another ally’s clean attack regardless of slot order', () => {
  for (const ids of [
    [1308, 1006, 1106],
    [1006, 1308, 1106],
  ]) {
    const gear = ids.map((id) => ({ eidolon: id === 1006 ? 2 : 0 }))
    const { st, cast } = scenario(ids, { gear })()
    const basic = cast(2, 'basic')
    assert.equal(basic.checks.length, 1)
    assert.equal(st.custom[1308].dreams, 6)
    const q = cast(2, 'ult')
    assert.equal(q.checks.length, 2)
    assert.equal(st.custom[1308].dreams, 7)
    const resisted = scenario(ids, { gear, enemy: { effectRes: 1 } })()
    resisted.cast(2, 'basic')
    assert.equal(resisted.st.custom[1308].dreams, 5)
    assert.equal(countDebuffs(resisted.st), 1) // E2's passive 20% vulnerability
  }
})

test('When Silver Wolf E2 hits a target missed by Pela, Knot placement uses both sets of hits regardless of slot order', () => {
  const variants = [
    [1308, 1006, 1106],
    [1006, 1308, 1106],
  ].map((ids) =>
    scenario(ids, {
      gear: ids.map((id) => ({ eidolon: id === 1006 ? 2 : 0 })),
      enemy: { effectRes: 0.4, count: 3 },
    }),
  )
  let extraTarget = false
  for (let i = 0; i < 48; i++) {
    const fights = variants.map((init) => init(i))
    const start = fights[0].st.custom[1308].knots.indexOf(5)
    const [q] = fights.map((fight) => fight.cast(2, 'ult'))
    const [first, second] = fights.map((fight) => fight.st.custom[1308].knots)
    assert.deepEqual(first, second)
    if (!q.checks[start].success && q.checks[3 + start].success) {
      extraTarget = true
      assert.equal(first[start], 6)
    }
  }
  assert.ok(extraTarget)
})

// https://news.17173.com/z/xqtd/content/04112024/142819083.shtml
// At 40% Effect RES the per-hit signature proc chance is 60%, giving
// 84% by hit two and 99.83616% by hit seven against one target.
test('Aventurine’s signature checks bounces independently and buffs the hit that first succeeds', () => {
  const init = scenario([1308, 1304], { gear: [{}, lc(23023)], enemy: { effectRes: 0.4 } })
  const trials = 512
  let first = 0,
    second = 0,
    seventh = 0
  for (let i = 0; i < trials; i++) {
    const { cast, rows, st } = init(i)
    st.custom[1304].bet = 6
    cast(1, 'ult')
    const fua = rows().find((r) => r.action === 'F')
    assert.equal(fua.hits.length, 7)
    for (const c of fua.checks) close(c.chance, 0.6)
    const proc = fua.checks.findIndex((c) => c.success)
    if (proc === 0) first++
    if (proc >= 0 && proc < 2) second++
    if (proc >= 0) seventh++
    assert.equal(st.units[0].energy, 6 + Number(proc >= 0))
    for (const [n, hit] of fua.hits.entries())
      close(hit.factors.vulnerability, proc >= 0 && n >= proc ? 1.1 : 1)
  }
  assert.ok(Math.abs(first / trials - 0.6) < 0.06)
  assert.ok(Math.abs(second / trials - 0.84) < 0.05)
  assert.ok(Math.abs(seventh / trials - 0.9983616) < 0.01)
})

test('Aventurine gains one to seven Blind Bets per Ultimate. Unnerved and E2 bypass Effect RES, his cone does not', () => {
  const init = scenario([1308, 1304], { gear: [{}, { ...lc(23023), eidolon: 2 }], enemy: { effectRes: 1 } })
  const bets = new Set()
  for (let i = 0; i < 96; i++) {
    const { cast, rows, buff, st } = init(i)
    cast(1, 'basic')
    cast(1, 'ult')
    const fua = rows().find((r) => r.action === 'F')
    if (fua) {
      assert.equal(fua.checks.length, 7)
      assert.ok(fua.checks.every((c) => c.chance === 0 && !c.success))
    }
    assert.ok(buff('avent:e2') && buff('avent:unnerved') && !buff('avent:coneVuln'))
    assert.equal(st.units[0].energy, 7)
    bets.add(st.custom[1304].bet + (fua ? 7 : 0))
  }
  assert.deepEqual([...bets].sort(), [1, 2, 3, 4, 5, 6, 7])
  const fixed = init(null)
  fixed.cast(1, 'ult')
  assert.equal(fixed.st.custom[1304].bet, 4)
})

test('Trend fills in for a resisted field, never doubling the reward from the same enemy action', () => {
  const init = scenario([1308, 1218, 1304], {
    gear: [{}, {}, lc(21016)],
    stats: [{}, {}, { effectHitRate: 1 }],
    enemy: { effectRes: 0.4, spd: 150, incoming: { target: 'all', hpLoss: 0.05, energy: 0 } },
  })
  const seen = new Set()
  for (let i = 0; i < 24; i++) {
    const { st, cast, tick } = init(i)
    cast(1, 'ult')
    tick()
    seen.add(st.custom[1218].charges)
    assert.ok(st.enemy.dots.some((d) => d.key === 'lc:trend:2'))
    assert.equal(st.custom[1308].dreams, 7)
  }
  assert.equal(seen.size, 2)
})

test('Detailed four-unit attempts exactly match the sampled server run with techniques and effects enabled', () => {
  for (const ids of [
    ['1308', '1106', '1218', '1304'],
    ['1305', '1006', '1004', '1304'],
  ]) {
    const profile = structuredClone(presets[0].profile)
    profile.team = ids.map((id) => {
      const m = makeMember(id)
      m.policy.mode = id === '1304' ? 'basicOnly' : 'skillFirst'
      m.policy.ultMode = 'asap'
      m.statOverrides = { effectHitRate: 0.2 }
      return m
    })
    Object.assign(profile.enemy, {
      count: 3,
      spd: 142,
      effectRes: 0.4,
      controlRes: 0.5,
      statusRes: {},
      incoming: { target: 'all', hpLoss: 0.05, energy: 10 },
    })
    profile.options.techniques = true
    profile.options.critMode = 'never'
    const input = { profile, seed: 28481 }
    const series = trials({ ...input, iterations: 16 })
    assert.ok(new Set(series.totals).size > 1)
    for (const index of [series.minimum, series.maximum]) {
      const fight = attempt({ ...input, index })
      assert.equal(fight.total, series.totals[index])
      assert.ok(fight.timeline.some((e) => e.checks?.some((c) => !c.success)))
      assert.deepEqual(attempt({ ...input, index }).timeline, fight.timeline)
    }
  }
})

// https://hsr.keqingmains.com/pela/
test('Pela’s AoE damage uses each actual Exposed roll, including a miss on the focus', () => {
  const init = scenario([1106], { enemy: { count: 5, effectRes: 0.5 } })
  let mixed = 0
  for (let i = 0; i < 32; i++) {
    const { cast, st } = init(i)
    const ult = cast(0, 'ult')
    const checks = ult.checks
    assert.equal(checks.length, 5)
    if (!checks[0].success && checks.some((c) => c.success)) mixed++
    const expected = checks.map((c) => 1 / (2 - (c.success ? 0.4 : 0)))
    const sum = expected.reduce((a, b) => a + b, 0)
    close(ult.hits[0].factors.def, sum / 5)
    for (const [p, t] of [st.enemy, ...st.enemy.sides].entries())
      close(t.damage / ult.damage, expected[p] / sum)
  }
  assert.ok(mixed > 0)
})
