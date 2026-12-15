import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { chooseTargets } from '../vendor/engine2/aggro.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration, run, clearNode } from '../server/model.js'
import { withWave, withNode } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { trials, attempt } from '../server/trials.js'

const atk = 625.5117
const stage = catalog.stages.find((w) => w.key === '12.2.2')
const profile = withWave(presets[0].profile, stage, 0, false, true)
const enemy = configuration(profile).enemy

function build(ids = [1105, 1009, 1211, 1106], change = {}) {
  return setup(ids, {
    enemy: { ...enemy, scriptAttack: atk, ...change },
    options: { details: true },
    stats: ids.map(() => ({ hp: 30000, def: 1150, spd: 30, critRate: 0, energyRegen: 0 })),
  })
}
function tick(f, av) {
  f.st.units[0].nextAv = av
  f.st.pending = null
  advance(f.st, f.ctx)
  return logToArray(f.st.log).filter((x) => x.nikador)
}
test('At 158.4 SPD the linked body acts twice, 280% single then 180% to all, before the copies arrive', () => {
  const f = build()
  assert.equal(tick(f, 60).length, 0)
  const [single, aoe] = tick(f, 68)
  assert.equal(single.nikador, 12)
  assert.equal(aoe.nikador, 13)
  close(single.av, 63.13)
  assert.equal(single.av, aoe.av)
  assert.equal(aoe.extraAction, true)
  assert.equal(single.incoming.length, 1)
  close(single.incoming[0].damage.raw, atk * 2.8)
  close(single.incoming[0].damage.taken, atk * 1.4)
  close(single.incoming[0].energyAfter, 15)
  assert.equal(aoe.incoming.length, 4)
  for (const t of aoe.incoming) {
    close(t.damage.raw, atk * 1.8)
    close(t.damage.taken, atk * 0.9)
    close(t.energyAfter - t.energyBefore, 10)
  }
  const log = logToArray(f.st.log)
  assert.ok(log.findIndex((x) => x.summon) > log.indexOf(aoe))
})
test('Day and Night ten-hit attack never repeats a recipient consecutively when alternatives exist', () => {
  for (const size of [1, 2, 3, 4]) {
    const f = build([1105, 1009, 1211, 1106].slice(0, size))
    const entry = tick(f, 128).find((e) => e.nikador === 14)
    close(entry.av, 126.26)
    const path = entry.targeting.path
    assert.equal(path.length, 10)
    assert.equal(new Set(path).size, size)
    assert.ok(path.every((id, i) => !i || size === 1 || id !== path[i - 1]))
    assert.equal(entry.incoming.length, size)
    for (const t of entry.incoming) {
      const n = path.filter((id) => id === t.charId).length
      close(t.energyAfter - t.energyBefore, 5 * n)
      close(t.damage.raw, atk * 0.9 * n)
      close(t.damage.taken, atk * 0.45 * n)
      close(t.hpBefore - t.hpAfter, t.damage.taken / 30000)
    }
  }
})
test('Taunt overrides only the first bounce, even odds without a taunt, and isolation redirects every hit', () => {
  const { st, ctx } = build([1104, 1102, 1221, 1009])
  const shot = { target: 'aggro', bounces: 10 }
  const copy = cloneState(st)
  const { targeting } = chooseTargets(st, ctx, shot)
  assert.deepEqual(
    targeting.odds.map((t) => t.chance),
    [0.25, 0.25, 0.25, 0.25],
  )
  assert.deepEqual(chooseTargets(copy, ctx, shot).targeting, targeting)
  st.enemy.debuffs.push({ stat: 'taunt', src: 0 })
  const forced = chooseTargets(st, ctx, shot)
  assert.equal(forced.targeting.focus, '1104')
  assert.equal(forced.targeting.reason, 'taunt')
  assert.notEqual(forced.targeting.path[1], '1104')
  st.custom['1221'].parry = true
  assert.equal(chooseTargets(st, ctx, shot).targeting.path[0], '1221')
  st.shared.territory = 3
  assert.deepEqual(chooseTargets(st, ctx, shot).targeting.path, Array(10).fill('1009'))
})
test('Seeded bounce draws exclude only the previous seat and do not consume ordinary aggro or crit streams', () => {
  const { st, ctx } = build([1104, 1102, 1221, 1009])
  const shot = { target: 'aggro', bounces: 10 }
  const counts = Object.fromEntries(ctx.members.map((m) => [m.charId, 0]))
  const after = { ...counts }
  for (let index = 0; index < 4096; index++) {
    st.rng = randomState(42, index)
    const path = chooseTargets(st, ctx, shot).targeting.path
    counts[path[0]]++
    assert.ok(path.every((t, i) => i === 0 || t !== path[i - 1]))
    if (path[0] === '1104') after[path[1]]++
  }
  assert.deepEqual(Object.keys(st.rng.streams), ['incoming:bounce'])
  for (const n of Object.values(counts)) assert.ok(Math.abs(n - 1024) < 118)
  assert.equal(after['1104'], 0)
  for (const [key, n] of Object.entries(after))
    if (key !== '1104') assert.ok(Math.abs(n - counts['1104'] / 3) < 65)
})
test('Second bar opens with one bounce attack. Ten hits trigger only one Clara counter', () => {
  const f = build([1107])
  f.st.enemy.phase = 2
  const [first] = tick(f, 64)
  assert.equal(first.nikador, 14)
  assert.equal(first.incoming.length, 1)
  assert.equal(first.targeting.path.length, 10)
  const events = logToArray(f.st.log)
  const beforeNext = events.slice(events.indexOf(first) + 1)
  const end = beforeNext.findIndex((e) => e.nikador || e.summon)
  assert.ok(end > 0)
  assert.equal(beforeNext.slice(0, end).filter((e) => e.charId === '1107' && e.action === 'F').length, 1)
})
test('12.2 scripted hits never leak to wave one, a manual preset or a non-legion enemy', () => {
  const p = withNode(presets[22].profile, catalog.stages, '12.2')
  p.enemy.nextWave.foes[0].scriptAttack = atk
  p.battle.cycles = 6
  p.options.beamWidth = 4
  const full = run(p)
  inspectReport(full, p)
  assert.ok(full.timeline.some((x) => x.nikador === 12 && x.wave === 2))
  assert.ok(full.timeline.some((x) => x.nikador === 14 && x.wave === 2))
  const first = full.timeline.filter((x) => x.wave === 1)
  assert.ok(first.some((e) => e.incoming && e.enemyMove))
  assert.ok(first.every((e) => !e.nikador))
  const legacy = structuredClone(p)
  delete legacy.enemy.attacks
  const old = run(legacy)
  assert.ok(old.timeline.filter((x) => x.wave === 1).every((x) => !x.incoming))
  assert.ok(old.timeline.some((e) => e.nikador === 12 && e.wave === 2))
  const node = clearNode(p)
  assert.equal(node.total, full.total)
  assert.equal(node.reachedAt, full.reachedAt)
  for (const change of [
    { incoming: { target: 'all', energy: 0, hpLoss: 0 } },
    { scriptAttack: undefined },
    { nextPhase: undefined },
    { mode: 'broken', alwaysBroken: true },
    { defeatAll: false, attacks: undefined },
  ]) {
    assert.deepEqual(tick(build([1105], change), 130), [])
  }
})
test('Series count each direct bounce once, and the same seed replays damage, targets and shield spending', () => {
  const p = structuredClone(profile)
  p.enemy.scriptAttack = atk
  p.options.beamWidth = 1
  p.battle.cycles = 1
  const args = { profile: p, seed: 315, iterations: 8 }
  const s = trials(args)
  const counts = Object.fromEntries(p.team.map((m) => [m.charId, 0]))
  for (let index = 0; index < args.iterations; index++) {
    const r = attempt({ profile: p, seed: args.seed, index })
    inspectReport(r, p)
    assert.equal(r.total, s.totals[index])
    for (const e of r.timeline)
      if (e.targeting) for (const id of e.targeting.path ?? [e.targeting.focus]) counts[id]++
  }
  assert.ok(Object.values(counts).reduce((a, b) => a + b, 0) > 8)
  for (const t of s.incoming) {
    assert.equal(t.direct, counts[t.charId])
    assert.equal(t.adjacent, 0)
  }
})

test('The pre-charge sequence never loops the interrupt fallback at the end of a turn', () => {
  const f = build()
  assert.deepEqual(
    tick(f, 128)
      .map((e) => e.nikador)
      .slice(0, 3),
    [12, 13, 14],
  )
  const g = build()
  g.st.enemy.phase = 2
  const steps = tick(g, 195).map((e) => e.nikador)
  assert.notDeepEqual(steps.slice(0, 3), [14, 12, 12])
})
test('Only one body in the last wave gets the attack script. Several regular foes do not', () => {
  const f = build([1105], { count: 2 })
  assert.equal(tick(f, 70).length, 0)
  const two = withNode(presets[22].profile, catalog.stages, '12.2')
  two.enemy.sides = undefined
  two.enemy.count = 1
  two.enemy.nextPhase = 'legion'
  two.enemy.scriptAttack = atk
  two.enemy.maxHp = 99999999
  two.options.beamWidth = 1
  const r = run(two)
  assert.ok(!r.transition)
  assert.ok(!r.timeline.some((e) => e.nikador))
})
test('No hit uses an empty shield twice and no redirected packet earns Fu Xuan direct-hit energy', () => {
  const f = build([1105, 1208, 1211, 1106])
  f.st.enemy.phase = 2
  f.st.units[0].buffs.push({ stat: 'shield', value: 100, key: 'demo', stacks: 1 })
  f.st.units[1].buffs.push({ stat: 'hpPct', value: 0, key: 'fu:hp', stacks: 1 })
  const [event] = tick(f, 64)
  assert.equal(event.nikador, 14)
  const target = event.incoming.find((x) => x.charId === '1105')
  close(target.damage.absorbed, 100)
  close(target.damage.shieldAfter, 0)
  const fu = event.incoming.find((x) => x.charId === '1208')
  close(
    fu.damage.transferred,
    event.incoming.reduce((sum, t) => sum + (t.damage.diverted ?? 0), 0),
  )
  close(fu.energyAfter - fu.energyBefore, 5 * event.targeting.path.filter((id) => id === '1208').length)
  assert.ok(fu.damage.transferred > 0)
})

test('Blade gains two charges from the two actual attacks before the copies, none from the cap', () => {
  const f = build([1205])
  const actions = tick(f, 65)
  assert.deepEqual(
    actions.map((e) => e.nikador),
    [12, 13],
  )
  const c = f.st.custom['1205']
  assert.equal(c.charge, 2)
  assert.equal(c.hpRatio, 0.5)
  close(
    c.tally,
    actions.reduce((sum, e) => sum + e.incoming[0].damage.taken, 0),
  )
  assert.equal(c.hpLimit, 0.5)
})
