import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, combatStats, hitDamage, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { trials, attempt } from '../server/trials.js'
import { clearNode, configuration, run } from '../server/model.js'
import { catalog, presets } from '../server/catalog.js'
import { withWave, withNode } from '../shared/hall.js'
import { rankingScore } from '../shared/objective.js'
import { fieldProgress } from '../vendor/engine2/reinforcements.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const stage = catalog.stages.find((w) => w.key === '12.1.2')
const profile = withWave(presets[0].profile, stage, 0, false, true)
const hp = 19832163
const clock = 10000 / 190.08
const bug = 1735314
const interval = 10000 / 174.24
const stats = { atk: 2150, spd: 35, critRate: 1, critDmg: 1, elementDmg: 0, breakEffect: 0 }
function fixture(change = {}, ids = [1105, 1211], mode = 'expected', critRate = 1) {
  return setup(ids, {
    enemy: { ...configuration(profile).enemy, nemesis: 2, ...change },
    options: { details: true, critMode: mode },
    stats: ids.map(() => ({ ...stats, critRate })),
  })
}
const view = (f) => combatView(f.st, f.ctx)
const events = (f) => logToArray(f.st.log)
const result = (f) => buildResult(f.st, f.ctx)
function enter(f) {
  advance(f.st, f.ctx)
  return events(f).find((e) => e.arrivals)
}
function attack(f, amount, position, actor = 0, count = 1) {
  const hit = {
    dmgType: 'basic',
    element: 'Physical',
    mult: amount / 900,
    scaling: 'atk',
    target: 'aoe',
    position,
  }
  return castSkill(
    f.st,
    f.ctx,
    actor,
    {
      ...f.ctx.members[actor].skills.basic,
      hits: Array.from({ length: count }, () => ({ ...hit })),
      toughness: {},
      spCost: 0,
    },
    'A',
    { noSP: true, noEnergy: true },
  )
}
test('12.1.2 activates at 10000/190.08, with four independent stings and exactly one HP bar', () => {
  assert.equal(profile.enemy.behavior, 'swarm')
  const f = fixture()
  assert.equal(f.st.enemy.sides.length, 0)
  const e = enter(f)
  close(e.av, clock)
  assert.equal(e.arrivals.length, 4)
  assert.equal(e.swarm.selected, '1211')
  assert.equal(f.st.pending.unit, 1)
  close(f.st.av, clock)
  assert.equal(f.st.enemy.spdCur, 285.12)
  close(f.st.enemy.nextAv, clock + 10000 / 285.12)
  assert.equal(f.st.enemy.toughness, 600)
  const r = result(f)
  assert.equal(r.byTarget[0].hpLeft, hp)
  assert.equal(r.reinforcements.goal, 1)
  for (const [i, t] of f.st.enemy.sides.entries()) {
    assert.equal(r.byTarget[i + 1].hpLeft, bug)
    close(t.nextAv, clock + interval * (0.75 + 0.25 * i))
    assert.equal(t.toughness, 180)
    assert.equal(t.spdCur, 174.24)
  }
  close(combatStats(f.st, view(f), 1).breakEffect, 2)
  close(combatStats(f.st, view(f), 0).breakEffect, 0)
})
test('Critical restriction only applies to the unselected hero against the four bugs, including forced crit mode', () => {
  for (const mode of ['expected', 'always']) {
    const f = fixture({}, [1105, 1211], mode)
    enter(f)
    const h = { dmgType: 'basic', element: 'Physical', mult: 1, scaling: 'atk' }
    const amount = (actor, target, pos) =>
      hitDamage(f.st, view(f), actor, { ...h, target, position: pos }, 0).total
    close(amount(0, 'single', 0), 1800)
    close(amount(0, 'single', 2), 720)
    close(amount(0, 'adjacent'), 1440)
    close(amount(0, 'aoe'), 1800 + 4 * 720)
    close(amount(1, 'aoe'), 1800 + 4 * 1440)
    attack(f, 900)
    const r = result(f)
    close(r.byTarget[0].damage, 1800)
    for (const t of r.byTarget.slice(1)) close(t.damage, 720)
  }
})
test('Selecting a summoner advances the combat summon but not an unrelated countdown', () => {
  const f = fixture({ nemesis: 1 }, [1204, 1105])
  const e = enter(f)
  assert.equal(e.swarm.selected, '1204')
  close(f.st.timers.find((t) => t.id === 'jy:lord').nextAv, clock)
  assert.equal(f.st.pending.unit, 0)
})
test('The single-target benchmark explicitly discloses static Swarm mode', () => {
  const p = withWave(presets[0].profile, stage)
  const r = run(p)
  assert.equal(r.byTarget.length, 1)
  assert.ok(r.warnings.some((w) => w.includes('роя')))
  inspectReport(r, p)
})

function waitThrough(f, av) {
  for (const u of f.st.units) u.nextAv = av
  advance(f.st, f.ctx)
}
test('Corrosion is limited by a full attack, not by individual components or the current HP', () => {
  const one = fixture({}, [1105, 1211], 'never')
  attack(one, hp * 0.01, 0, 0, 3)
  close(one.st.enemy.corrosion, 198321.63)
  const distinct = fixture({}, [1105, 1211], 'never')
  for (let j = 0; j < 3; j++) attack(distinct, hp * 0.01, 0)
  close(distinct.st.enemy.corrosion, 594964.89)
  for (let j = 0; j < 13; j++) attack(distinct, hp * 0.01, 0)
  close(distinct.st.enemy.corrosion, 2974824.45)
  close(fieldProgress(distinct.st), hp * 0.16)
  enter(distinct)
  waitThrough(distinct, 140)
  const recovered = events(distinct).filter((e) => e.swarm?.healed)
  assert.equal(recovered.length, 1)
  close(recovered[0].swarm.healed, 1983216.3)
  close(distinct.st.enemy.corrosion, hp * 0.05)
  const r = result(distinct)
  close(r.byTarget[0].healed, hp * 0.1)
  close(r.reinforcements.healed, hp * 0.1)
  close(r.byTarget[0].hpLeft, hp * 0.94)
  close(r.reinforcements.effective, hp * 0.16)
  close(rankingScore(r), hp * 0.06)
  close(fieldProgress(distinct.st), hp * 0.06)
  attack(distinct, hp * 2, 0)
  const final = result(distinct)
  close(final.reinforcements.healed, hp * 0.1)
  close(final.reinforcements.effective, hp * 1.1)
  close(rankingScore(final), hp)
})
test('Skill06 adds 20 flat SPD, lasts two actual turns and cannot retroactively change a bug action', () => {
  const f = fixture()
  enter(f)
  const boost = clock + 10000 / 285.12
  waitThrough(f, boost - 0.1)
  const bug = f.st.enemy.sides[0]
  close(bug.nextAv, clock + interval * 0.75)
  const fast = ((bug.nextAv - boost) * 174.24) / 194.24 + boost
  waitThrough(f, boost + 0.1)
  close(bug.nextAv, fast)
  assert.equal(bug.spdCur, 194.24)
  waitThrough(f, fast + 0.1)
  assert.equal(f.st.enemy.charges, 2)
  close(bug.nextAv, fast + 10000 / 194.24)
  const special = boost + ((clock + interval * 1.5 - boost) * 174.24) / 194.24
  waitThrough(f, special + 0.1)
  const ult = events(f).find((e) => e.swarm?.skill === 5)
  close(ult.av, special)
  assert.equal(f.st.enemy.charges, 0)
  assert.ok(f.st.enemy.replication)
  waitThrough(f, fast + 10000 / 194.24 + 0.1)
  assert.equal(bug.spdCur, 174.24)
  close(bug.nextAv, fast + 10000 / 194.24 + interval)
})
test('Killing the last sting clears Corrosion, boss speed and player mark, opens an extended break window', () => {
  const f = fixture({}, [1105, 1211], 'never')
  enter(f)
  attack(f, 300000, 0)
  const before = f.st.enemy.nextAv
  attack(f, 3000000)
  assert.equal(f.st.enemy.sides.length, 0)
  assert.equal(f.st.enemy.corrosion, 0)
  assert.equal(f.st.enemy.replication, false)
  assert.equal(f.st.enemy.spdCur, 190.08)
  assert.equal(f.st.enemy.broken, true)
  assert.equal(f.st.enemy.toughness, 0)
  close(f.st.enemy.nextAv, clock + (before - clock) * 1.5 + 2.25 * clock)
  close(combatStats(f.st, view(f), 1).breakEffect, 0)
  assert.equal(result(f).reinforcements.minionKills, 4)
  assert.equal(events(f).filter((e) => e.swarm?.skill === 7).length, 1)
  assert.equal(f.st.enemy.swarmWindow, true)
  waitThrough(f, f.st.enemy.nextAv + 0.01)
  assert.equal(f.st.enemy.broken, false)
  assert.equal(f.st.enemy.swarmWindow, false)
})

test('The first sting hits living neighbours for Wind damage before the 3-turn debuff. Its HP loss is not player damage', () => {
  const f = fixture({}, [1105, 1211], 'never')
  enter(f)
  attack(f, 3000000, 1)
  const after = result(f)
  // 15% of 1,735,314 base damage. Equal levels. Intact bars.
  const first = bug * 0.15 * 0.5
  assert.equal(f.st.enemy.sides.length, 3)
  assert.equal(f.st.enemy.toughness, 570)
  close(after.byTarget[0].selfLoss, first)
  assert.equal(after.byTarget[0].damage, 0)
  close(rankingScore(after), first)
  for (const t of after.byTarget.slice(2)) close(t.selfLoss, first * 0.8)
  const d = events(f).find((e) => e.defeat).defeat.burst
  assert.equal(d.length, 4)
  close(d[0].paid, first)
  assert.deepEqual(
    d.map((x) => x.stacks),
    [1, 1, 1, 1],
  )
  assert.deepEqual(
    d.map((x) => x.bar),
    [10, 0, 0, 0],
  )
  const hit = () =>
    hitDamage(
      f.st,
      view(f),
      0,
      { dmgType: 'basic', element: 'Physical', mult: 1, scaling: 'atk', position: 0 },
      0,
    ).total
  close(hit(), 990)
  attack(f, 3000000, 1)
  close(result(f).byTarget[0].selfLoss, first * 2.1)
  close(hit(), 1080)
  assert.equal(f.st.enemy.corrosion ?? 0, 0)
  waitThrough(f, f.st.enemy.nextAv + 0.1)
  waitThrough(f, f.st.enemy.nextAv + 0.1)
  close(hit(), 1080)
  waitThrough(f, f.st.enemy.nextAv + 0.1)
  close(hit(), 900)
})
test('Chain explosions can finish an adjacent sting and the body, without paying extra energy or inventing a hero kill', () => {
  const f = fixture({ maxHp: 170000 }, [1105, 1211], 'never')
  enter(f)
  attack(f, (bug - 50000) / 0.8, 2)
  attack(f, 3000000, 1)
  const r = result(f)
  assert.equal(r.reinforcements.minionKills, 2)
  const kills = events(f).filter((e) => e.defeat)
  assert.deepEqual(
    kills.map((e) => e.position),
    [1, 2, 0],
  )
  for (const entry of kills.slice(1)) {
    assert.equal(entry.charId, null)
    assert.equal(entry.defeat.code, 'sting')
    assert.equal(entry.defeat.energy, 0)
  }
  close(rankingScore(r), 170000)
  assert.equal(r.byTarget[0].damage, 0)
  assert.equal(r.byTarget[0].hpLeft, 0)
  close(r.reachedAt, clock)
})
test('A Wind-weak boss can break on one death without losing Replication or delaying the break twice', () => {
  const f = fixture({}, [1105, 1211], 'never')
  enter(f)
  const boss = f.st.enemy
  boss.toughness = 30
  const next = boss.nextAv
  attack(f, 3000000, 1)
  assert.equal(boss.broken, true)
  assert.equal(boss.replication, true)
  close(boss.nextAv, next + (0.25 * clock) / 1.5)
  attack(f, 3000000)
  assert.equal(boss.replication, false)
  assert.equal(boss.breaks, 1)
  close(boss.nextAv, clock + (next - clock) * 1.5 + 2.25 * clock)
})

test('Two waves separate healing from environmental deaths in the leaderboard, timeline and seeded replay', () => {
  const p = withNode(presets[3].profile, catalog.stages, '12.1')
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.battle.cycles = 4
  p.enemy.nextWave.foes[0].nemesis = 2
  p.options.beamWidth = 2
  const r = run(p)
  inspectReport(r, p)
  const first = r.timeline.find((e) => e.arrivals)
  close(first.av, r.transition.at + clock)
  assert.equal(first.position, 2)
  assert.equal(first.swarm.selected, p.team[1].charId)
  assert.equal(first.wave, 2)
  assert.equal(r.reinforcements.goal, 3)
  const b = clearNode(p)
  assert.equal(b.hp, hp + 2)
  assert.ok(b.healed > 0 && b.selfLoss > 0)
  assert.equal(b.total, r.total)
  close(b.progress, rankingScore(r) / b.hp)
  const options = { profile: p, seed: 71212 }
  const sampled = trials({ ...options, iterations: 5 })
  for (let index = 0; index < 5; index++) {
    const replay = attempt({ ...options, index })
    inspectReport(replay, p)
    assert.equal(sampled.totals[index], replay.total)
    assert.equal(sampled.reinforcements.removedHP[index], rankingScore(replay))
  }
})

test('After forced break Fugue uses the second wave body of 200 points, never the 120 of the first enemy', () => {
  const p = withNode(presets[0].profile, catalog.stages, '12.1')
  const enemy = configuration(p).enemy
  enemy.maxHp = enemy.sides[0].maxHp = 1
  const f = setup([1105, 1225], { enemy, options: { details: true }, stats: [stats, stats] })
  attack(f, 100000)
  const e = enter(f)
  assert.equal(e.wave, 2)
  close(f.st.shared.exoMax, 120 * 3 * 0.4)
  attack(f, 3000000)
  assert.equal(f.st.enemy.replication, false)
  assert.equal(f.st.enemy.broken, true)
  close(f.st.shared.exo, 200 * 3 * 0.4)
  const exit = events(f).find((e) => e.swarm?.skill === 7)
  close(exit.targetExo[2], 80)
})

test('A death burst excludes the normal attack toughness multiplier and clamps only effective HP paid on lethal damage', () => {
  for (const startBroken of [false, true]) {
    const f = fixture({ maxHp: 100000 }, [1105, 1211], 'never')
    enter(f)
    f.st.enemy.broken = startBroken
    f.st.enemy.toughness = startBroken ? 0 : 600
    attack(f, 3000000, 1)
    const receipt = events(f).find((e) => e.defeat?.burst).defeat.burst
    close(receipt[0].damage, 130148.55)
    close(receipt[0].paid, 100000)
    close(receipt[0].bar, startBroken ? 0 : 10)
    close(result(f).reinforcements.selfLoss, 100000)
    assert.equal(result(f).byTarget[0].damage, 0)
  }
})

test('A zero-chance panel in forced critical mode does not erase the per-enemy lock on a grouped strike', () => {
  const f = fixture({}, [1105, 1211], 'always', 0)
  enter(f)
  close(combatStats(f.st, view(f), 0).critRate, 0)
  const h = { target: 'aoe', dmgType: 'basic', element: 'Physical', mult: 1, scaling: 'atk', count: 2 }
  const r = hitDamage(f.st, view(f), 0, h, 0)
  close(r.total, 2 * (1800 + 4 * 720))
  close(r.total * r.portions[0], 3600)
  for (const s of r.portions.slice(1)) close(r.total * s, 1440)
})
test('A sampled critical on the body cannot turn a non-selected ally into a critical attacker against any sting', async () => {
  const { randomState, sampleHit } = await import('../vendor/engine2/random.js')
  const f = fixture({}, [1105, 1211], 'expected', 0.5)
  enter(f)
  const ctx = view(f)
  const h = { target: 'aoe', dmgType: 'basic', element: 'Physical', mult: 1, scaling: 'atk', count: 2 }
  const outcomes = new Set()
  for (let i = 0; i < 80; i++) {
    f.st.rng = randomState(17, i)
    const r = hitDamage(f.st, ctx, 0, h, 0)
    close(r.total, 2 * (1350 + 4 * 720))
    sampleHit(f.st, ctx, 0, r, r.total)
    outcomes.add(r.factors.critCount)
    close(r.total * r.portions[0], 1800 + 900 * r.factors.critCount)
    for (const s of r.portions.slice(1)) close(r.total * s, 1440)
  }
  assert.deepEqual([...outcomes].sort(), [0, 1, 2])
})

const atk = 625.5117
const crew = [1105, 1009, 1106, 1005]
function bossHits(f) {
  return events(f).filter((e) => e.action === 'enemy' && e.incoming && !e.position)
}
test('12.1.2 attack table: one opening, Skill03, Skill01 + blast and Skill05 with four living stings', () => {
  assert.equal(profile.enemy.scriptAttack, atk)
  const f = fixture({}, crew, 'never')
  enter(f)
  waitThrough(f, 140)
  const hits = bossHits(f)
  assert.deepEqual(
    hits.map((e) => e.swarm.attack),
    [1, 3, 1, 2, 5],
  )
  for (const [i, n] of [2.4, 4.6, 3.6, 3.6, 5].entries()) {
    const e = hits[i]
    close(e.incoming[0].damage.raw, atk * n)
    for (const [j, h] of e.incoming.entries()) {
      close(h.damage.raw, atk * (i === 3 && j ? 3 : n))
      const target = crew.indexOf(Number(h.charId))
      const def = f.stats(target).def
      close(h.damage.taken, (h.damage.raw * 1150) / (def + 1150))
      close(h.energyAfter - h.energyBefore, 10)
    }
    if (i > 0 && i < 4) {
      assert.notEqual(e.targeting.focus, '1009')
      close(e.targeting.odds[1].chance, 0)
    }
  }
  assert.equal(hits[4].incoming.length, 4)
  assert.equal(hits[4].swarm.skill, 5)
  assert.equal(hits[2].av, hits[3].av)
  assert.ok(hits[3].incoming.length > 1)
  assert.equal(f.st.enemy.turns, 4)
})
test('Per-sting bonuses use surviving adds, not original slot count. Single hero can always be the target', () => {
  const f = fixture({ nemesis: 1 }, [1105], 'never')
  enter(f)
  attack(f, 3e6, 2)
  waitThrough(f, 124)
  const hits = bossHits(f)
  assert.deepEqual(
    hits.map((e) => e.swarm.attack),
    [1, 3, 1, 2],
  )
  for (const [i, n] of [2.4, 4.2, 3.3, 3.3].entries()) {
    close(hits[i].incoming[0].damage.raw, atk * n)
    assert.equal(hits[i].targeting.focus, '1105')
    close(hits[i].targeting.odds[0].chance, 1)
  }
})
test('A manual encounter disables all automatic Swarm hits without suppressing the boss timeline', () => {
  for (const manual of [false, true]) {
    const f = fixture(
      manual ? { incoming: { target: 'first', rawDamage: 121, energy: 5 } } : { scriptAttack: undefined },
      crew,
    )
    enter(f)
    waitThrough(f, 140)
    assert.equal(events(f).filter((e) => e.action === 'sting').length, 4)
    const hits = events(f).filter((e) => e.incoming)
    assert.equal(hits.length, manual ? 4 : 0)
    for (const hit of hits) close(hit.incoming[0].damage.raw, 121)
  }
})
test('Legacy Swarm attacks are inactive outside a finite replication fight. Trials expose incoming and lethal samples', () => {
  const p = structuredClone(profile)
  delete p.enemy.attacks
  p.battle.cycles = 2
  p.options.beamWidth = 1
  const seed = 33312
  for (const active of [true, false]) {
    p.enemy.defeatAll = active
    const r = run(p)
    inspectReport(r, p)
    const sample = trials({ profile: p, iterations: 3, seed })
    assert.equal(!!sample.incoming, active)
    assert.equal(!!sample.lethal, active)
    const hits = r.timeline.filter((e) => e.incoming)
    assert.equal(!!hits.length, active)
    if (active) {
      const total = sample.incoming.reduce((n, t) => n + t.direct, 0)
      let observed = 0
      for (let index = 0; index < 3; index++) {
        const replay = attempt({ profile: p, seed, index })
        inspectReport(replay, p)
        observed += replay.timeline.filter((e) => e.targeting).length
        assert.equal(
          sample.lethal.includes(index),
          replay.byMember.some((m) => m.received?.firstLethal != null),
        )
      }
      assert.equal(total, observed)
    }
  }
})

test('A Clara counter can eliminate the last attacking sting and immediately end Replication', () => {
  const f = fixture({ nemesis: 1 }, [1107, 1211], 'never')
  enter(f)
  for (let i = 0; i < 3; i++) attack(f, 9000000, 1)
  const { st } = f
  st.enemy.nextAv = 1000
  st.pending = null
  st.units[1].nextAv = 350
  st.units[0].nextAv = 150
  // The last sting has already suffered one or more Wind bursts. Leave
  // it alive with 1 HP while retaining all damage attribution.
  const probe = attack(f, 1000, 1)
  const target = result(f).byTarget[4]
  attack(f, (1000 * (target.hpLeft - 1)) / probe.damage, 1)
  assert.equal(st.enemy.sides.length, 1)
  close(result(f).byTarget[4].hpLeft, 1)
  advance(st, f.ctx)
  const log = events(f)
  const at = log.findLastIndex((e) => e.action === 'sting')
  assert.ok(at > 0)
  assert.deepEqual(
    log.slice(at, at + 4).map((e) => e.action),
    ['sting', 'F', 'defeat', 'swarm'],
  )
  assert.equal(log[at + 1].hits[0].position, 4)
  assert.equal(log[at + 2].position, 4)
  assert.equal(log[at + 3].swarm.skill, 7)
  assert.equal(st.enemy.sides.length, 0)
  assert.equal(st.enemy.replication, false)
  assert.equal(st.enemy.broken, true)
  assert.equal(result(f).reinforcements.minionKills, 4)
})

test('A Trend Burn follows the original attacking sting after a death moves it to a different slot', () => {
  const f = setup([1104, 1308], {
    options: { details: true, critMode: 'never' },
    gear: [{ lightcone: { id: '21016', superimposition: 1 } }],
    stats: [stats, stats],
    enemy: { ...configuration(profile).enemy, burnImmune: true, nemesis: 1 },
  })
  enter(f)
  const { st } = f
  st.pending = null
  st.enemy.nextAv = 1000
  for (const side of st.enemy.sides) side.nextAv = 1000
  st.enemy.sides[2].nextAv = 80
  st.units[0].nextAv = 96
  st.units[1].nextAv = 900
  advance(st, f.ctx)
  assert.equal(st.enemy.dots[0].position, 3)
  attack(f, 3000000, 1)
  assert.deepEqual(st.field.slots, [0, 2, 3, 4])
  assert.equal(st.enemy.dots[0].position, 2)
  st.pending = null
  st.units[0].nextAv = 152
  advance(st, f.ctx)
  const dot = events(f).find((e) => e.action === 'DoT')
  assert.equal(dot.position, 3)
  assert.equal(dot.hits[0].position, 3)
  assert.deepEqual(
    st.enemy.dots.map((d) => [d.owner, d.position, d.remaining]),
    [[0, 2, 2]],
  )
})
