// https://hsr.keqingmains.com/misc/beginner-guide/
// https://hsr.keqingmains.com/misc/speed-guide/
// https://honkai-star-rail.fandom.com/wiki/Toughness
import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { randomState } from '../vendor/engine2/random.js'
import { advance, buildResult, castSkill, cloneState, hookApi } from '../vendor/engine2/sim.js'

const base = 3767.5533
const single = { main: 30 }
const area = { aoe: 30 }
const blast = { main: 30, adjacent: 15 }
const physicalBreak = 2 * base * (0.5 + 10 / 40) * 0.5 * 0.9

function group(count = 3, others = [], enemy = {}, element = 'Physical', gear = []) {
  const tools = setup([1105, ...others], {
    gear,
    stats: [{ breakEffect: 0, spd: 25 }],
    enemy: { allowBreak: true, toughness: 30, spd: 100, weak: [element], count, ...enemy },
  })
  const { st, ctx } = tools
  const m = ctx.members[0]
  m.element = element
  const action = (toughness, state = st) => {
    const hit = { ...m.skills.basic.hits[0], element }
    const hits = [{ ...hit, target: toughness.aoe ? 'aoe' : 'single' }]
    if (toughness.adjacent) hits.push({ ...hit, target: 'adjacent', mult: 0.5 })
    return castSkill(state, ctx, 0, { ...m.skills.basic, hits, toughness }, 'A')
  }
  const bars = () => [st.enemy, ...st.enemy.sides].map((e) => e.toughness)
  const owner = hookApi(st, ctx, 0)
  return { ...tools, action, bars, owner }
}

function sum(event, type) {
  return event.hits.reduce((v, h) => v + (h.type === type ? h.dmg : 0), 0)
}

test('focus break does not remove 10% DR on neighbours or convert their unbroken bars into Super Break', () => {
  const { st, ctx, action, owner } = group()
  owner.addBuff({ key: 'test', stat: 'superBreak', value: 1 })
  const one = action(single)
  close(one.damage, 450 + physicalBreak)
  const two = action(area)
  close(sum(two, 'basic'), 500 + 450 * 2)
  close(sum(two, 'superBreak'), base * 0.5)
  close(sum(two, 'break'), physicalBreak * 2)
  close(two.toughnessReduced, 60)
  assert.equal(buildResult(st, ctx).breaks, 3)
  const three = action(area)
  close(sum(three, 'basic'), 1500)
  close(sum(three, 'superBreak'), 3 * base * 0.5)
})

test('blast only reaches two adjacent enemies and preserves independent progress for the next hit', () => {
  const { action, bars } = group(5)
  const first = action(blast)
  close(first.damage, 900 + physicalBreak)
  assert.deepEqual(bars(), [0, 15, 15, 30, 30])
  const second = action(blast)
  close(second.damage, 500 + 450 + physicalBreak * 2)
  assert.deepEqual(bars(), [0, 0, 0, 30, 30])
  const third = action(area)
  close(third.damage, 3 * 500 + 2 * 450 + 2 * physicalBreak)
  assert.deepEqual(bars(), [0, 0, 0, 0, 0])
})

test('side damage and super break use each condition before the hit, including The Dahlia exception', () => {
  const { action, owner } = group(5)
  owner.addBuff({ key: 'sb', stat: 'superBreak', value: 2 })
  owner.addBuff({ key: 'permit', stat: 'superBreakUnbroken', value: 1 })
  action(single)
  const hit = action(area)
  close(sum(hit, 'superBreak'), base * (1 + 4 * 0.9))
  close(hit.hits[0].factors.toughness, (1 + 4 * 0.9) / 5)
  close(sum(hit, 'break'), 4 * physicalBreak)
})

test('different secondary bars, statuses and clocks are isolated across beam forks', () => {
  const { st, action, bars } = group(3)
  action(blast)
  const other = cloneState(st)
  action(area, other)
  assert.deepEqual(bars(), [0, 15, 15])
  assert.deepEqual(
    other.enemy.sides.map((s) => s.toughness),
    [0, 0],
  )
  assert.equal(st.enemy.dots.length, 1)
  assert.equal(other.enemy.dots.length, 3)
  assert.equal(st.enemy.sides[0].nextAv, 100)
  assert.equal(other.enemy.sides[0].nextAv, 125)
})

test('a different expiry on the primary leaves the sides broken and bleeds tick on their own turns', () => {
  const { st, ctx, action, owner, bars, logs } = group()
  action(single)
  owner.advance(0.5, 'enemy')
  action(area)
  st.units[0].nextAv = 150
  advance(st, ctx)
  assert.deepEqual(bars(), [0, 30, 30])
  const ticks = logs().filter((e) => e.action === 'DoT')
  assert.deepEqual(
    ticks.map((e) => e.av),
    [125, 125],
  )
  for (const e of ticks) close(e.damage, base * 0.75)
  close(sum(action(area), 'basic'), 500 + 2 * 450)
})

test('Harmony Trailblazer talent activates per break and its extra delay affects the respective enemy only', () => {
  const { st, action } = group(3, [8005])
  const start = st.units[1].energy
  action(area)
  close(st.units[1].energy - start, 3 * 10)
  for (const enemy of [st.enemy, ...st.enemy.sides]) close(enemy.nextAv, 155)
})

test('Exo bars do not replace the natural bars of other enemies. No overflow converts on the same hit', () => {
  const { st, action } = group(3)
  st.shared.exoMax = 15
  action(single)
  const second = action(area)
  close(second.toughnessReduced, 15 + 2 * 30)
  close(sum(second, 'break'), physicalBreak / 0.9 + 2 * physicalBreak)
  assert.equal(st.shared.exo, 0)
  assert.deepEqual(
    st.enemy.sides.map((s) => s.exo),
    [15, 15],
  )
  const third = action(area)
  close(sum(third, 'break'), (physicalBreak / 0.9) * 2)
  close(third.toughnessReduced, 30)
})

// https://www.prydwen.gg/star-rail/characters/herta
// https://hsr.keqingmains.com/misc/4s-at-a-glance/
test('Herta spins once for the focus then twice for crossing both remaining thresholds', () => {
  const { st, logs, cast } = setup([1013, 1105], { enemy: { count: 3, maxHp: 900 } })
  cast('basic', 1)
  const spins = () => logs().filter((e) => e.action === 'F')
  assert.equal(spins().length, 1)
  close(spins()[0].damage, 180 * 3)
  close(st.units[0].energy, 5)
  close(st.enemy.damage, 630)
  close(st.enemy.sides[0].damage, 180)
  const skill = cast('skill')
  close(skill.damage, 450 + 2 * 450 * 1.45)
  assert.equal(spins().length, 2)
  close(spins()[1].damage, 2 * 180 * 3)
  close(st.units[0].energy, 45)
  cast('skill')
  assert.equal(spins().length, 2)
})

test('Herta crossing other HP thresholds within a spin continues in the same action', () => {
  const { st, logs, cast } = setup([1013, 1105], { enemy: { count: 3, maxHp: 300 }, gear: [{ eidolon: 2 }] })
  cast('basic', 1)
  const spins = logs().filter((e) => e.action === 'F')
  assert.equal(spins.length, 1)
  assert.equal(spins[0].hits.length, 3)
  close(spins[0].damage, 180 * 3 * 3)
  close(st.units[0].energy, 15)
  close(st.enemy.sides[1].damage, 540)
})

test('Seele receives her 50% free skill when only the focus is wounded', () => {
  const { logs, cast, st } = setup([1102], { enemy: { count: 5, maxHp: 900 } })
  cast('basic')
  assert.deepEqual(
    logs().map((e) => e.action),
    ['basic', 'E*'],
  )
  close(st.enemy.damage, 450 + 1620)
  assert.ok(st.enemy.sides.every((s) => !s.damage))
})

test('Ice and Quantum control read separate stacks and timers. Imprisonment slows only its own enemy', () => {
  for (const [element, expected] of [
    ['Ice', 125],
    ['Quantum', 145],
    ['Imaginary', 155 / 0.9],
  ]) {
    const { st, action, ctx, logs } = group(3, [], {}, element)
    action(blast)
    close(st.enemy.nextAv, expected)
    assert.deepEqual(
      st.enemy.sides.map((s) => s.nextAv),
      [100, 100],
    )
    action(blast)
    for (const side of st.enemy.sides) close(side.nextAv, expected)
    action(single)
    if (element === 'Quantum') {
      assert.equal(st.shared.breakControl.stacks, 3)
      assert.equal(st.enemy.sides[0].breakControl.stacks, 1)
    }
    st.units[0].nextAv = 183
    advance(st, ctx)
    assert.ok(st.enemy.sides.every((s) => !s.broken && s.spdCur === 100))
    if (element !== 'Imaginary') assert.equal(logs().filter((e) => e.action === 'breakStatus').length, 3)
    if (element === 'Ice') for (const enemy of [st.enemy, ...st.enemy.sides]) close(enemy.nextAv, 275)
  }
})

test('Ruan Mei delays each marked target once and makes no extra attack against the focus', () => {
  const { st, ctx, logs, action, cast } = group(3, [1303])
  cast('ult', 1)
  action(area)
  for (const u of st.units) u.nextAv = 200
  advance(st, ctx)
  assert.deepEqual(
    logs()
      .filter((e) => e.action === 'trigger')
      .map((e) => e.position)
      .sort(),
    [0, 1, 2],
  )
  assert.ok(st.enemy.sides.every((s) => !s.broken && !s.rmSpent))
  close(st.enemy.damage, st.enemy.sides[0].damage)
})

// https://www.prydwen.gg/star-rail/characters/firefly/
test('SAM consumes 40% of max HP, retains at least 1 and restores 20/25% with A+/E+', () => {
  const { st, cast, stats } = setup([1310])
  const sam = st.custom[1310]
  cast('skill')
  close(sam.hpRatio, 0.6)
  cast('skill')
  cast('skill')
  close(sam.hpRatio * stats().hp, 1)
  cast('ult')
  cast('enhancedBasic')
  close(sam.hpRatio, 0.2 + 1 / stats().hp)
  cast('enhancedSkill')
  close(sam.hpRatio, 0.45 + 1 / stats().hp)
})

test('Firefly E+ implants exactly the blast group. The opening dive instead reaches all five', () => {
  const enemy = { weak: [], toughness: 1000 }
  const b = group(5, [1310], enemy, 'Fire')
  b.cast('ult', 1)
  b.cast('enhancedSkill', 1)
  assert.deepEqual(b.bars(), [865, 932.5, 932.5, 1000, 1000])
  b.action(area)
  assert.deepEqual(b.bars(), [835, 902.5, 902.5, 1000, 1000])
  const t = group(5, [1310], enemy, 'Fire')
  t.cast('technique', 1)
  t.action(area)
  assert.deepEqual(t.bars(), [910, 910, 910, 910, 910])
})

test('a two-turn implant expires on each enemy clock and remains isolated across branches', () => {
  const { st, ctx, cast, action, bars, owner } = group(3, [1310], { weak: [], toughness: 1000 }, 'Fire')
  cast('technique', 1)
  owner.advance(0.5, 'enemy', 1)
  for (const u of st.units) u.nextAv = 220
  const branch = cloneState(st)
  advance(st, ctx)
  assert.deepEqual(
    [st.enemy, ...st.enemy.sides].map((e) => e.turns),
    [2, 1, 2],
  )
  action(area)
  assert.deepEqual(bars(), [940, 910, 940])
  action(area, branch)
  assert.deepEqual(
    [branch.enemy, ...branch.enemy.sides].map((e) => e.toughness),
    [910, 910, 910],
  )
})

test('single-target Silver Wolf implant lets only the focus lose toughness to an ally AoE', () => {
  const { cast, action, bars } = group(3, [1006], { weak: [], toughness: 1000 }, 'Fire')
  cast('skill', 1)
  action(area)
  assert.deepEqual(bars(), [970, 1000, 1000])
})

// https://www.prydwen.gg/star-rail/characters/the-dahlia/
// https://www.taptap.cn/moment/752824785339156606
test('Dahlia adds 20 fixed toughness per Firefly implant, one 10% energy refund per cast, up to half', () => {
  const { cast, st, bars } = group(5, [1310, 1321], { weak: [], toughness: 2000 }, 'Fire')
  st.custom[1321].lastFollow = st.units[2].turns // isolate A6 from the five bounce follow-up
  cast('ult', 1)
  cast('enhancedSkill', 1)
  assert.deepEqual(bars(), [1805, 1872.5, 1872.5, 2000, 2000])
  close(st.units[1].energy, 5 + 24)
  st.units[1].energy = 117
  cast('enhancedSkill', 1)
  close(st.units[1].energy, 120)
  st.units[1].energy = 160
  cast('enhancedSkill', 1)
  close(st.units[1].energy, 160)
})

// https://www.prydwen.gg/star-rail/characters/welt/
test('Welt applies prison and Weightless to all five clocks, then delays only actual hits eight times each', () => {
  const { st, cast, action } = group(5, [1004], { toughness: 5000 })
  cast('ult', 1)
  const targets = [st.enemy, ...st.enemy.sides]
  for (const e of targets) {
    close(e.spdCur, 85)
    close(e.nextAv, 112 / 0.85)
  }
  for (let j = 0; j < 10; j++) action(single)
  action(blast)
  action(area)
  for (const [p, e] of targets.entries()) close(e.nextAv, (112 + 4 * (p === 0 ? 8 : p <= 2 ? 2 : 1)) / 0.85)
})

test('Silver Wolf breaking three bars inflicts one Bug per target', () => {
  const { st, action } = group(3, [1006])
  action(area)
  for (const e of [st.enemy, ...st.enemy.sides])
    assert.equal(e.debuffs.filter((b) => b.key.startsWith('wolf:bug:')).length, 1)
})

test('one delayed enemy cannot cause a slow effect to expire on all targets', () => {
  const { st, ctx, owner } = group(3)
  owner.addDebuff({ key: 'test', stat: 'slow', value: 0.25, duration: 1, scope: 'aoe' })
  owner.advance(0.5, 'enemy', 2)
  st.units[0].nextAv = 160
  advance(st, ctx)
  close(st.enemy.nextAv, 10000 / 75 + 100)
  close(st.enemy.sides[0].nextAv, 10000 / 75 + 100)
  close(st.enemy.sides[1].nextAv, 15000 / 75)
  assert.deepEqual(
    [st.enemy, ...st.enemy.sides].map((t) => t.spdCur),
    [100, 100, 75],
  )
})

test('team techniques affect the clocks of distant targets as well', () => {
  for (const id of [8007, 1108, 1305, 1004]) {
    const { st } = setup([id], { options: { techniques: true }, enemy: { spd: 100, count: 5 } })
    assert.ok(st.enemy.nextAv > 100, String(id))
    for (const e of st.enemy.sides) close(e.nextAv, st.enemy.nextAv)
  }
})

test('mixed DEF, RES and vulnerability keep the correct total, crit weights and target split', () => {
  const { owner, st, action } = group(3, [], { toughness: 1000 })
  owner.addDebuff({ key: 'all', stat: 'resShred', value: 0.1 })
  owner.addDebuff({ key: 'first', stat: 'defShred', value: 0.5 }, 0)
  owner.addDebuff({ key: 'second', stat: 'resShred_Physical', value: 0.25 }, 1)
  owner.addDebuff({ key: 'third', stat: 'vuln', value: 0.2 }, 2)
  const expected = [(900 * 1.1) / 1.5, (900 * 1.35) / 2, (900 * 1.1 * 1.2) / 2]
  const total = expected.reduce((sum, v) => sum + v, 0)
  const e = action(area)
  close(e.damage, total)
  const { factors: f, portions } = e.hits[0]
  close(f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final, total)
  for (const [p, t] of [st.enemy, ...st.enemy.sides].entries()) {
    close(t.damage, expected[p])
    close(f.critWeights[p], expected[p] / total)
    close(portions[p], expected[p] / total)
  }
  close(action(blast).damage, expected[0] + (expected[1] + expected[2]) / 2)
  close(action(single).damage, expected[0])
})

test('mixed effects change break damage, Super Break share and subsequent damage on that enemy only', () => {
  const { owner, st, action } = group(3)
  owner.addBuff({ key: 'sb', stat: 'superBreak', value: 1 })
  owner.addDebuff({ key: 'first', stat: 'vuln_break', value: 0.5 }, 0)
  owner.addDebuff({ key: 'second', stat: 'defShred', value: 1 }, 1)
  const first = action(area)
  close(sum(first, 'break'), 4.5 * physicalBreak)
  const second = action(area)
  close(sum(second, 'superBreak'), 4.5 * base * 0.5)
  const sb = second.hits.find((h) => h.type === 'superBreak')
  ;[1.5, 2, 1].forEach((x, i) => close(sb.portions[i], x / 4.5))
  close(st.enemy.sides[0].damage, 2 * st.enemy.sides[1].damage)
})

test('other targets retain their RES after Silver Wolf implants a weakness on a single enemy', () => {
  const { cast, action } = group(3, [1006], { weak: [], toughness: 1000 }, 'Fire')
  cast('skill', 1)
  close(action(area).damage, 450 * (1.33 + 2))
})

test('target-specific bonus and CRIT DMG enter the mean and each individual roll once', () => {
  const totals = new Set()
  for (let seed = -1; seed < 48; seed++) {
    const { owner, ctx, st, action } = group(2, [], { toughness: 1000 })
    ctx.opts.critMode = 'expected'
    if (seed >= 0) st.rng = randomState(seed, 0)
    owner.addBuff({ key: 'crit', stat: 'critRate', value: 0.5 })
    owner.addDebuff({ key: 'more', stat: 'dmgBonus', value: 0.5 }, 0)
    owner.addDebuff({ key: 'cd', stat: 'critDmg', value: 0.5 }, 1)
    const hit = action(area).hits[0]
    const { factors: f } = hit
    close(f.critDmg, (1.5 * 0.5 + 1) / 2.5)
    close(
      f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final,
      hit.dmg,
    )
    if (seed < 0) {
      close(st.enemy.damage, 675 * 1.25)
      close(st.enemy.sides[0].damage, 450 * 1.5)
    } else {
      assert.ok([675, 1012.5].some((n) => Math.abs(n - st.enemy.damage) < 0.01))
      assert.ok([450, 900].some((n) => Math.abs(n - st.enemy.sides[0].damage) < 0.01))
      totals.add(hit.dmg.toFixed(1))
    }
  }
  assert.equal(totals.size, 4)
})

test('Jiaoqiu skill vulnerability follows 2/1/1/0/0 Ashen Roast stacks for the next team AoE', () => {
  const { cast, action } = group(5, [1218], { toughness: 1000 })
  cast('skill', 1)
  const attack = action(area)
  close(attack.damage, 450 * (1.2 + 2 * 1.15 + 2))
  for (const [i, expected] of [1.2, 1.15, 1.15, 1, 1].entries())
    close(attack.hits[0].portions[i] * attack.damage, 450 * expected)
})

test('Firekiss increases damage against enemies actually afflicted by Burn', () => {
  const { st, ctx, cast, action } = group(5, [1210], { toughness: 1000 })
  cast('skill', 1)
  for (const u of st.units) u.nextAv = 120
  advance(st, ctx)
  close(action(area).damage, 450 * (3 * 1.07 + 2))
})

test('Aventurine without a signature cone also rolls one real recipient per bounce in trials', () => {
  const { st, cast, logs } = group(5, [1304], { toughness: 1000 })
  st.rng = randomState(815, 0)
  st.custom[1304].bet = 6
  cast('ult', 1)
  const fua = logs().find((e) => e.action === 'F')
  assert.equal(fua.hits.length, 7)
  const enemies = new Set(fua.hits.map((h) => h.position))
  assert.ok(enemies.size > 1)
  assert.ok(!enemies.has(undefined))
})

// https://www.prydwen.gg/star-rail/light-cones/whereabouts-should-dreams-rest/
const dreams = { lightcone: { id: '23025', superimposition: 1 } }
test('Whereabouts slows only Firefly’s broken targets, including both neighbours', () => {
  const { st, cast } = setup([1310], {
    gear: [dreams],
    enemy: { count: 5, weak: [], spd: 100, toughness: 65, allowBreak: true },
  })
  cast('ult')
  cast('enhancedSkill')
  const group = [st.enemy, ...st.enemy.sides]
  assert.deepEqual(
    group.map((e) => e.broken),
    [true, true, true, false, false],
  )
  assert.deepEqual(
    group.map((e) => e.spdCur),
    [80, 80, 80, 100, 100],
  )
})
test('Whereabouts increases the next Super Break for the wearer on Routed recipients only', () => {
  const { st, ctx } = setup([1008, 1105], {
    gear: [dreams],
    stats: [{ breakEffect: 0 }, { breakEffect: 0 }],
    enemy: { count: 3, alwaysBroken: true, spd: 100 },
  })
  hookApi(st, ctx, 0).addBuff({ key: 'team', stat: 'superBreak', value: 1 }, 'team')
  const strike = (i, toughness) => {
    const skill = ctx.members[i].skills.basic
    const hit = { ...skill.hits[0], target: toughness.aoe ? 'aoe' : 'single' }
    return sum(castSkill(st, ctx, i, { ...skill, hits: [hit], toughness }, 'A'), 'superBreak')
  }
  const first = strike(0, single)
  assert.ok(first > 0)
  const group = [st.enemy, ...st.enemy.sides]
  assert.deepEqual(
    group.map((e) => e.spdCur),
    [80, 100, 100],
  )
  close(strike(1, area), 3 * base * 0.5)
  close(strike(0, area), first * (1.24 + 2))
  assert.deepEqual(
    group.map((e) => e.spdCur),
    [80, 80, 80],
  )
  close(strike(0, area), first * 1.24 * 3)
})

test('Lingsha E1 tracks a single broken neighbour and leaves the other defense multipliers unchanged', () => {
  const { st, ctx, action } = group(3, [1222], { toughness: 120 }, 'Physical', [{}, { eidolon: 1 }])
  const l = hookApi(st, ctx, 1)
  // Isolate a single broken neighbour during a natural Break with E1.
  st.enemy.sides[1].toughness = 15
  action(blast)
  const d = action(area)
  close(d.damage, 900 + 1000 / 1.8)
  for (let p = 0; p < 3; p++)
    assert.equal(
      l.enemy(p).debuffs.some((b) => b.key === 'lingsha:e1'),
      p === 2,
    )
})

test('Open windows on the Swarm, Sam and each Zandar transformation also amplify Super Break exactly once', () => {
  for (const [condition, ratio] of [
    [{ samWindow: true }, 1.5],
    [{ swarmWindow: true }, 1.5],
    [{ zandarSwitches: 1 }, 1.5],
    [{ zandarSwitches: 2 }, 2],
  ]) {
    const { st, owner, action } = group(1)
    owner.addBuff({ key: 'probe', stat: 'superBreak', value: 1 })
    Object.assign(st.enemy, { broken: true, toughness: 0 }, condition)
    const hit = action(single)
    close(sum(hit, 'superBreak'), base * 0.5 * ratio)
  }
})
