import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, close, setup } from '../test-support/battle.js'
import { advance, buildResult, cloneState, hookApi } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { inspectReport } from '../tools/inspect-report.mjs'

function battle(ids, maxHp, count = 1, options = {}) {
  const b = setup(ids, {
    ...options,
    enemy: { maxHp, count, reinforcements: { energy: 5, goal: 100 }, ...options.enemy },
  })
  const unit = (i = 0) => hookApi(b.st, b.ctx, i)
  const byTarget = () => buildResult(b.st, b.ctx).byTarget
  const followUps = (id = 1013) => b.logs().filter((e) => e.charId === String(id) && e.action === 'F')
  return { ...b, unit, byTarget, followUps }
}

// https://www.prydwen.gg/star-rail/characters/himeko/
test('Himeko recovers five extra Energy per personal Ultimate defeat, with ERR, never on Skill kills', () => {
  for (const energy of [5, 10]) {
    const b = battle([1003, 1302], 500, 3, {
      enemy: { reinforcements: { energy } },
      stats: [{ energyRegen: 0.2 }],
    })
    b.unit().cast('ult')
    close(b.unit().unit.energy, (5 + 3 * (energy + 5)) * 1.2)
    const last = b.logs().at(-1)
    assert.equal(last.defeat.type, 'ult')
    close(last.energy, b.unit().unit.energy)
    b.unit(1).cast('ult')
    close(b.unit().unit.energy, (5 + 3 * (energy + 5)) * 1.2)
    b.unit().setEnergy(0)
    b.unit().cast('skill')
    close(b.unit().unit.energy, (30 + energy) * 1.2)
  }
})

// https://www.prydwen.gg/star-rail/characters/argenti/
// https://hsr.keqingmains.com/q/jade-quickguide/
test('Argenti and Jade count each new enemy, even on ally kills, without refreshing turn or attack stacks', () => {
  const b = battle([1003, 1302, 1314], 500, 3, { stats: [{}, { energyRegen: 0.2 }] })
  const argenti = b.unit(1),
    jade = b.unit(2)
  close(argenti.unit.energy, 3 * 2 * 1.2)
  assert.equal(jade.custom.assets, 3)
  b.unit().cast('skill')
  close(argenti.unit.energy, 4 * 2 * 1.2)
  assert.equal(jade.custom.assets, 4)
  b.unit().cast('ult')
  close(argenti.unit.energy, 7 * 2 * 1.2)
  assert.equal(jade.custom.assets, 7)
  assert.equal(jade.custom.charge, 0)
  close(jade.unit.nextAv, 50)
  assert.equal(argenti.custom.apotheosis, undefined)
  argenti.cast('skill')
  close(argenti.unit.energy, (10 * 2 + 30 + 3 * 3 + 3 * 5) * 1.2)
  assert.equal(argenti.custom.apotheosis, 3)
  assert.equal(jade.custom.assets, 10)
  for (let i = 0; i < 15; i++) b.unit().cast('ult')
  assert.equal(jade.custom.assets, 50)
})

// https://www.prydwen.gg/star-rail/characters/herta/
test('A replacement can trigger Herta at exactly 50% again. Killing the first target below half adds no spin', () => {
  const b = battle([1013, 1302], 900)
  b.unit(1).cast('basic')
  assert.equal(b.followUps().length, 1)
  assert.equal(b.byTarget()[0].hpLeft, 270)
  const branch = cloneState(b.st)
  b.unit(1).cast('basic')
  assert.equal(b.followUps().length, 1)
  assert.equal(b.unit().custom.triggered[0], false)
  assert.equal(branch.custom[1013].triggered[0], true)
  assert.equal(b.byTarget()[0].hpLeft, 900)
  b.unit(1).cast('basic')
  assert.equal(b.followUps().length, 2)
  close(b.unit().unit.energy, 10)
  assert.equal(b.byTarget()[0].hpLeft, 270)
})

test('Herta queues the lethal threshold and subsequent new crossings within one follow-up, without a nested cast', () => {
  const b = battle([1013, 1003], 800, 3)
  // 900 on the primary, 360 on each neighbour. The first spin crosses
  // both neighbours, and spin three crosses the new primary.
  b.unit(1).cast('skill')
  assert.equal(b.followUps().length, 1)
  close(b.followUps()[0].damage, base * 0.4 * 3 * 4)
  close(b.unit().unit.energy, 4 * 5 + 2 * 5)
  assert.deepEqual(
    b.byTarget().map((t) => t.hpLeft),
    [80, 800, 800],
  )
  assert.deepEqual(b.unit().custom.triggered, [true, false, false])
  assert.equal(b.unit().custom.spins, 0)
})

// https://www.reddit.com/r/HonkaiStarRail/comments/1e0kc4y/
test('Herta banks spins on a full wipe until an attack leaves a live target. One cast may exceed the formation size', () => {
  const b = battle([1013, 1003], 1000, 3)
  b.unit(1).cast('ult')
  assert.equal(b.followUps().length, 0)
  assert.equal(b.unit().custom.spins, 3)
  b.unit(1).cast('basic')
  assert.equal(b.followUps().length, 1)
  close(b.followUps()[0].damage, base * 0.4 * 3 * 6)
  close(b.unit().unit.energy, 6 * 5 + 3 * 5)
  assert.deepEqual(
    b.byTarget().map((t) => t.defeats),
    [2, 2, 2],
  )
  assert.equal(b.unit().custom.spins, 0)
})

test('Herta cannot loop through an endless supply of one-hit targets, or refund energy for unfired spins', () => {
  const b = battle([1013, 1003], 10, 5)
  for (let i = 0; i < 12; i++) b.unit(1).cast('ult')
  assert.equal(b.followUps().length, 0)
  assert.equal(b.unit().custom.spins, 60)
  b.unit(1).cast('basic')
  assert.equal(b.followUps().length, 1)
  close(b.followUps()[0].damage, base * 0.4 * 5)
  close(b.unit().unit.energy, 5 + 5 * 5)
  assert.equal(b.unit().custom.spins, 0)
  assert.deepEqual(b.unit().custom.triggered, [false, false, false, false, false])
})

// https://hsr.keqingmains.com/the-herta/
test('The Herta transfers Interpretation to a survivor only, without doubling Answer or reapplying the 25 wave stacks', () => {
  const b = battle([1401, 1105], 400, 2)
  const c = b.unit().custom
  assert.deepEqual(c.interpretation, [26, 1])
  b.unit(1).cast('basic')
  assert.deepEqual(c.interpretation, [1, 28])
  assert.equal(c.answer, 29)
  for (let i = 0; i < 10; i++) b.unit(1).cast('basic')
  assert.deepEqual(c.interpretation, [1, 42])
  assert.equal(c.answer, 49)
  b.unit().cast('ult')
  assert.deepEqual(c.interpretation, [1, 1])
  assert.equal(c.answer, 53)
})

test('Simultaneous defeats cannot transfer Interpretation to each other. Only new entries add Answer', () => {
  const b = battle([1401, 1003], 350, 4)
  const c = b.unit().custom
  b.unit(1).cast('skill')
  // 29 at entry + 3 targets + 3 dual Erudition + 3 replacements.
  assert.equal(c.answer, 38)
  assert.deepEqual(c.interpretation, [1, 1, 1, 35])
  const branch = cloneState(b.st)
  b.unit(1).cast('ult')
  assert.deepEqual(c.interpretation, [1, 1, 1, 1])
  assert.deepEqual(branch.custom[1401].interpretation, [1, 1, 1, 35])
})

// https://www.prydwen.gg/star-rail/characters/serval/
test('Serval refreshes her personal 20% ATK for two turns on a DoT kill, but never on a teammate defeat', () => {
  const b = battle([1103, 1302], 450, 1, { enemy: { spd: 150 } })
  b.unit(1).cast('basic')
  assert.equal(b.unit().getBuff('serval:a6'), null)
  b.st.enemy.dots.push({
    position: 0,
    key: 'shock',
    owner: 0,
    remaining: 1,
    hit: { scaling: 'atk', dmgType: 'dot', element: 'Thunder', mult: 2 },
  })
  advance(b.st, b.ctx)
  assert.deepEqual(b.unit().getBuff('serval:a6'), { value: 0.2, stacks: 1, remaining: 2 })
  b.unit().cast('ult')
  assert.deepEqual(b.unit().getBuff('serval:a6'), { value: 0.2, stacks: 1, remaining: 2 })
})

test('Serval talent hits each Shocked enemy exactly once and only the defeated slot loses Shock', () => {
  const b = battle([1103], 700, 3)
  b.unit().cast('skill')
  // 140% against the primary, 60% on either side, 72% Talent on each.
  assert.deepEqual(
    b.byTarget().map((t) => t.hpLeft),
    [700, 106, 106],
  )
  assert.deepEqual(
    b.st.enemy.dots.map((dot) => dot.position),
    [1, 2],
  )
  const next = b.unit().cast('basic')
  assert.deepEqual(next.hits.find((h) => h.type === 'additional').positions, [1, 2])
  assert.deepEqual(
    b.byTarget().map((t) => t.defeats),
    [1, 1, 1],
  )
  assert.equal(b.st.enemy.dots.length, 0)
  assert.equal(b.unit().getBuff('serval:a6').stacks, 1)
})

test('When Jade’s Debt Collector damage crosses 50%, Herta reacts independently of ally slot order', () => {
  for (const ids of [
    [1013, 1314, 1302],
    [1314, 1013, 1302],
  ]) {
    const b = battle(ids, 1000, 3, { policy: ids.map((id) => (id === 1314 ? { buffTarget: 2 } : {})) })
    b.unit(ids.indexOf(1314)).cast('skill')
    // Argenti's own 450 is insufficient. Jade supplies another ~114.
    b.unit(2).cast('basic')
    assert.equal(b.followUps().length, 1)
    close(b.followUps()[0].damage, base * 0.4 * 3)
  }
})

test('Serval E6 no longer boosts a replacement, while the other Shocked enemies still take 30% more damage', () => {
  const b = battle([1103], 1000, 3, { gear: [{ eidolon: 6 }] })
  b.unit().cast('skill')
  assert.deepEqual(
    b.st.enemy.dots.map((d) => d.position),
    [1, 2],
  )
  const [main, adjacent, talent] = b.unit().cast('basic').hits
  close(main.factors.bonus, 1)
  close(adjacent.factors.bonus, 1.3)
  close(talent.factors.bonus, 1.3)
})

test('Serval E1 adjacent damage cannot be credited as overkill on the primary', () => {
  const b = battle([1103], 250, 2, { gear: [{ eidolon: 1 }] })
  b.unit().cast('basic')
  assert.deepEqual(
    b.byTarget().map((t) => t.defeats),
    [1, 1],
  )
  assert.deepEqual(
    b.byTarget().map((t) => t.overkill),
    [200, 20],
  )
})

test('Jade earns the kill when Debt Collector damage finishes an enemy on Himeko’s Ultimate', () => {
  const b = battle([1314, 1003], 1100, 3, { policy: [{ buffTarget: 1 }] })
  b.unit().cast('skill')
  b.unit(1).cast('ult')
  assert.deepEqual(
    b.byTarget().map((t) => t.defeats),
    [1, 1, 1],
  )
  assert.deepEqual(
    b
      .logs()
      .filter((e) => e.defeat)
      .map((e) => e.charId),
    ['1314', '1314', '1314'],
  )
  close(b.unit(1).unit.energy, 5)
  close(b.unit().unit.energy, 30 + 3 * 5)
  assert.equal(b.unit().custom.assets, 6)
  assert.equal(b.unit().custom.charge, 3)
})

// https://www.prydwen.gg/star-rail/characters/rappa/
test('Rappa charges on actual breaks, never on mere deaths. Her break debuff stays only on surviving targets', () => {
  const b = battle([1317, 1302, 1305], 3300, 3, {
    enemy: { elite: true, allowBreak: true, weak: ['Physical'], toughness: 30 },
  })
  b.unit(2).cast('basic')
  b.unit(1).cast('skill')
  const r = b.unit()
  assert.deepEqual(
    b.byTarget().map((t) => t.defeats),
    [1, 0, 0],
  )
  assert.equal(r.custom.charge, 6)
  close(r.unit.energy, 30)
  assert.deepEqual(
    [0, 1, 2].map((i) => r.enemy(i).debuffs.some((d) => d.key === 'rappa:a6')),
    [false, true, true],
  )
  for (let i = 0; i < 8; i++) b.unit(2).cast('basic')
  assert.equal(b.byTarget()[0].defeats, 2)
  assert.equal(r.custom.charge, 6)
  close(r.unit.energy, 30)
})

// https://www.prydwen.gg/star-rail/characters/rin-tohsaka/
test('Rin keeps unspent Gems when the opening AoE wipes the formation and earns no E1 Shadow Gem', () => {
  const b = battle([1508], 300, 3, { gear: [{ eidolon: 1 }], options: { techniques: true } })
  b.act('E+')
  const e = b.logs().find((row) => row.action === 'E+')
  assert.equal(e.hits.length, 1)
  assert.equal(b.st.sp, 2)
  assert.equal(b.unit().custom.gems, 39)
  assert.equal(b.unit().custom.shadow, 0)
})

test('Rin expends exactly three Gems per actual bounce. A trial redirects to a new living target every time', () => {
  const orders = new Set()
  for (let i = -1; i < 32; i++) {
    const b = battle([1508], 1700, 3, { gear: [{ eidolon: 1 }], options: { techniques: true } })
    if (i >= 0) b.st.rng = randomState(9214, i)
    b.act('E+')
    const e = b.logs().find((row) => row.action === 'E+')
    assert.equal(e.hits.length, 4)
    if (i >= 0) {
      const order = e.hits.slice(1).map((h) => h.position)
      orders.add(order.join())
      assert.deepEqual([...order].sort(), [0, 1, 2])
    }
    for (const hit of e.hits.slice(1)) close(hit.dmg, e.hits[0].dmg / 3)
    assert.deepEqual(
      b.byTarget().map((t) => t.defeats),
      [1, 1, 1],
    )
    assert.equal(b.unit().custom.gems, 30)
    assert.equal(b.unit().custom.shadow, 0)
  }
  assert.equal(orders.size, 6)
})

test('Rin E1 awards Shadow Gem only for the 30 actually spent, and that free cast cannot consume ordinary Gems', () => {
  const b = battle([1508], 10000, 1, { gear: [{ eidolon: 1 }], options: { techniques: true } })
  b.act('E+')
  assert.equal(b.unit().custom.gems, 9)
  assert.equal(b.unit().custom.shadow, 30)
  b.act('E+')
  assert.equal(b.unit().custom.gems, 9)
  assert.equal(b.unit().custom.shadow, 0)
  assert.equal(b.st.sp, 2)
})

test('Rin’s Ultimate assigns the secondary hit and vulnerability to the two other targets, not their replacement', () => {
  const b = battle([1508], 3000, 3)
  const q = b.unit().cast('ult')
  close(b.byTarget()[0].damage, q.hits[0].dmg)
  for (const p of [1, 2]) close(b.byTarget()[p].damage, q.hits[1].dmg / 2)
  assert.deepEqual(
    [0, 1, 2].map((i) =>
      b
        .unit()
        .enemy(i)
        .debuffs.some((d) => d.key === 'rin:ult'),
    ),
    [false, true, true],
  )
})

test('Argenti’s Ultimate cannot bounce into replacements after the initial AoE defeats the whole formation', () => {
  const b = battle([1302], 1200, 3, { policy: [{ ultMode: 'asap' }] })
  const a = b.unit()
  a.setEnergy(180)
  assert.ok(a.castUlt())
  const q = b.logs().find((row) => row.action === 'Q')
  assert.equal(q.hits.length, 1)
  close(q.damage, base * 2.8 * 3)
  close(a.unit.energy, 5 + 3 * (3 + 5 + 2))
})

test('Argenti’s 180-Energy Ultimate directs all six bounces and their Toughness to live targets only', () => {
  for (const trial of [false, true]) {
    const b = battle([1302], 4000, 3, {
      enemy: { allowBreak: true, weak: ['Physical'], toughness: 600 },
      policy: [{ ultMode: 'asap' }],
    })
    if (trial) b.st.rng = randomState(89, 0)
    const a = b.unit()
    for (let i = 0; i < 6; i++) a.cast('basic')
    a.setEnergy(180)
    assert.ok(a.castUlt())
    const q = b.logs().find((row) => row.action === 'Q')
    assert.equal(q.hits.length, 7)
    for (const h of q.hits.slice(1)) {
      if (trial) assert.ok([1, 2].includes(h.position))
      else assert.deepEqual(h.positions, [1, 2])
      close(h.factors.rolls, 1)
    }
    close(a.enemy().toughness, 600)
    close(a.enemy(1).toughness + a.enemy(2).toughness, 2 * (600 - 60) - 6 * 15)
    if (!trial) close(a.enemy(1).toughness, 495)
    close(a.unit.energy, 5 + 3 * 3 + 5 + 2)
  }
})

test('A self-sustaining The Herta party stops at the defeat goal, including detailed replays of sampled attempts', () => {
  const profile = structuredClone(presets[0].profile)
  profile.team = ['1401', '1013', '1314', '1003'].map((id) => {
    const m = makeMember(id)
    m.policy.mode = 'skillFirst'
    m.policy.ultMode = 'asap'
    if (id === '1314') m.policy.buffTarget = '1013'
    return m
  })
  const weak = ['Fire', 'Ice', 'Quantum']
  Object.assign(profile.enemy, {
    count: 5,
    maxHp: 45000,
    reinforcements: { energy: 5, goal: 30 },
    elite: false,
    boss: false,
    level: 95,
    toughness: 30,
    weak,
    spd: 130,
    mode: 'normal',
    res: { ...profile.enemy.res, Fire: 0, Ice: 0, Quantum: 0 },
    incoming: { target: 'all', energy: 10, hpLoss: 0.03 },
  })
  profile.battle.cycles = 2
  profile.options.techniques = true
  profile.options.critMode = 'expected'
  const input = { profile, seed: 5834 }
  const sample = trials({ ...input, iterations: 16 })
  const baseline = run(profile)
  assert.equal(sample.baseline, baseline.total)
  const check = (r) => {
    inspectReport(r)
    const defeats = r.timeline.filter((e) => e.action === 'defeat')
    assert.equal(defeats.length, r.reinforcements.defeats)
    assert.ok(defeats.length >= 30 && defeats.length < 35)
    assert.ok(Math.abs(r.reachedAt - defeats[29].av) < 0.02)
    const goal = r.timeline.indexOf(defeats[29])
    assert.ok(r.timeline.slice(goal).every((e) => e.action === 'defeat'))
    assert.ok(r.timeline.some((e) => e.charId === '1013' && e.action === 'F'))
  }
  check(baseline)
  for (const index of [sample.minimum, sample.maximum]) {
    const replay = attempt({ ...input, index })
    check(replay)
    assert.equal(replay.total, sample.totals[index])
    assert.deepEqual(replay.timeline, attempt({ ...input, index }).timeline)
  }
})
