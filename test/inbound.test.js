import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { run } from '../server/model.js'
import { presets, makeMember } from '../server/catalog.js'
import { inspectReport } from '../tools/inspect-report.mjs'
const example = { target: 'first', energy: 10, rawDamage: 3000 }
function fight(ids, hit = example, config = {}) {
  const f = setup(ids, {
    ...config,
    enemy: { level: 80, spd: 100, incoming: hit, ...config.enemy },
    stats: ids.map((_, i) => ({ hp: 5000, def: 2000, spd: 10, energyRegen: 0, ...config.stats?.[i] })),
  })
  function attacks(until = 120) {
    f.st.units[0].nextAv = until
    advance(f.st, f.ctx)
    return logToArray(f.st.log).filter((e) => e.incoming)
  }
  return { ...f, attacks }
}
test('DEF depends on the attacker level, not the defender level. A zero hit still grants attack energy', () => {
  const f = fight([1205])
  const [hit] = f.attacks()[0].incoming
  close(hit.hpAfter, 0.8)
  close(hit.energyAfter, 10)
  close(hit.damage.defense, 1 / 3)
  close(hit.damage.raw, 3000)
  close(hit.damage.taken, 1000)
  assert.equal(f.st.custom[1205].charge, 1)
  const g = fight([1205], { ...example, rawDamage: 0 })
  const [zero] = g.attacks()[0].incoming
  close(zero.hpAfter, 1)
  close(zero.energyAfter, 10)
  assert.equal(g.st.custom[1205].charge, 0)
  const high = fight([1105], example, { enemy: { level: 90 } })
  close(high.attacks()[0].incoming[0].damage.taken, (3000 * 1100) / 3100)
})
test('blast evaluates raw damage and armor separately on each target', () => {
  const f = fight(
    [1105, 1002, 1202],
    { ...example, target: 'blast', adjacent: { energy: 5, rawDamage: 1000 } },
    { stats: [{ def: 1000 }, { def: 500 }, { def: 3000 }] },
  )
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 1, order: 1, stacks: 1, value: 1 })
  const [focus, left, right] = f.attacks()[0].incoming
  assert.equal(focus.charId, '1002')
  close(focus.damage.taken, 2000)
  close(left.damage.taken, 500)
  close(right.damage.taken, 250)
  close(right.energyAfter, 5)
})
test('the API accepts one unit of damage at a time, records potential lethal hits and keeps simulating', () => {
  const p = structuredClone(presets[0].profile)
  p.team = [makeMember('1105')]
  p.enemy = {
    ...p.enemy,
    spd: 220,
    mode: 'normal',
    count: 1,
    weak: [],
    incoming: { ...example, rawDamage: 100000 },
  }
  p.battle.cycles = 2
  const report = run(p)
  inspectReport(report)
  const hits = report.timeline.flatMap((e) => e.incoming ?? [])
  assert.ok(hits.length >= 2)
  assert.ok(hits[0].damage.lethal)
  assert.ok(hits[0].hpAfter > 0)
  const v = report.byMember[0].received
  close(v.firstLethal, 10000 / 220)
  assert.ok(v.taken > hits[0].damage.taken)
  assert.ok(report.warnings.some((w) => w.includes('не хватило HP')))
  for (const bad of [
    { hpLoss: 0.2 },
    { rawDamage: undefined },
    { rawDamage: -1 },
    { target: 'blast', adjacent: { energy: 5, hpLoss: 0.2 } },
    { target: 'blast', adjacent: { energy: 0, rawDamage: 100, hpLoss: 0 } },
  ]) {
    p.enemy.incoming = { ...example, ...bad }
    assert.throws(() => run(p))
  }
})

const wearing = (id, superimposition = 1) => ({ lightcone: { id: String(id), superimposition } })

test('the Matrix redirects 65% before separate defenses and damage reduction. Transfers alone give no hit or ERR', () => {
  const f = fight([1105, 1208], example, {
    options: { techniques: true },
    stats: [{ def: 1000 }, { def: 3000 }],
  })
  const [target, fu] = f.attacks()[0].incoming
  close(target.damage.diverted, 1950)
  close(target.damage.taken, 1050 * 0.5 * 0.82)
  close(fu.damage.transferred, 1950)
  close(fu.damage.taken, 1950 * 0.25 * 0.82)
  assert.ok(fu.indirect)
  close(fu.energyAfter - fu.energyBefore, 0)
  close(target.energyAfter - target.energyBefore, 10)
  const g = fight(
    [1105, 1208],
    { ...example, target: 'all' },
    { options: { techniques: true }, stats: [{ def: 1000 }, { def: 3000 }] },
  )
  const group = g.attacks()[0].incoming
  assert.equal(group.length, 2)
  close(group[1].damage.taken, (1950 + 3000) * 0.25 * 0.82)
  close(group[1].energyAfter - group[1].energyBefore, 10)
  assert.ok(!group[1].indirect)
})
test('the talent applies without Matrix, no double mitigation for net HP or damage to Fu Xuan herself', () => {
  const first = fight([1105, 1208]).attacks()[0].incoming
  assert.equal(first.length, 1)
  close(first[0].damage.taken, 820)
  const self = fight([1208, 1105], example, { options: { techniques: true } }).attacks()[0].incoming
  assert.equal(self.length, 1)
  close(self[0].damage.taken, 820)
  const after = fight(
    [1105, 1208],
    { target: 'first', hpLoss: 0.15, energy: 10 },
    { options: { techniques: true } },
  ).attacks()[0].incoming
  assert.equal(after.length, 1)
  close(after[0].hpAfter, 0.85)
  assert.equal(after[0].damage, undefined)
})
test('Wildfire protects the party for five individual turns, Landau and Guard multiply for their wearer', () => {
  const gear = [{ ...wearing(21009), relics: { set2: '106' } }, wearing(21023, 5)]
  const f = fight([1104, 1001], { ...example, target: 'all' }, { gear })
  const [gepard, march] = f.attacks()[0].incoming
  close(gepard.damage.taken, 1000 * 0.84 * 0.92 * 0.84)
  close(march.damage.taken, 1000 * 0.84)
  const g = fight([1104, 1001], { ...example, target: 'all' }, { gear })
  g.st.units[0].turns = 5
  const [expired, active] = g.attacks()[0].incoming
  close(expired.damage.taken, 1000 * 0.84 * 0.92)
  close(active.damage.taken, 840)
})
test('teamwide RES uses only the strongest First Day copy, off-Path cones are inert', () => {
  const g = fight([1105, 1104, 1001], example, {
    gear: [wearing(21009, 5), wearing(21002, 5), wearing(21002, 1)],
  })
  close(g.attacks()[0].incoming[0].damage.taken, 880)
  const none = fight([1105], example, { gear: [wearing(21023)] })
  close(none.attacks()[0].incoming[0].damage.taken, 1000)
})
test('Clara takes multiplicative reductions from Svarog, Ultimate and E4 only after the first hit', () => {
  const f = fight([1107], example, { gear: [{ eidolon: 4 }] })
  f.cast('ult')
  const first = f.attacks(220)
  assert.equal(first.length, 2)
  close(first[0].incoming[0].damage.taken, 1000 * 0.9 * 0.75)
  close(first[1].incoming[0].damage.taken, 1000 * 0.9 * 0.75 * 0.7)
})

const shield = (f, i = 0, key) =>
  f.st.units[i].buffs.find((b) => b.stat === 'shield' && (!key || b.key === key))?.value ?? 0

test('GamerSky worked example. Knight raises a 1000 Wager to 1200 but the cap stays at 2000', () => {
  const f = fight([1304, 1105], example, {
    gear: [{ relics: { set4: '103' } }],
    stats: [{ def: (1000 - 320) / 0.24 }],
  })
  close(shield(f, 1), 1200)
  f.cast('skill')
  close(shield(f, 1), 2000)
})
test('a shield absorbs damage for Yanqing without cancelling enemy hit effects. A broken Wager counts once', () => {
  const f = fight([1209, 1304], { ...example, rawDamage: 1500 }, { gear: [{}, { eidolon: 1 }] })
  f.cast('skill')
  assert.equal(f.st.custom[1304].bet, 1) // Yanqing's follow-up before the attacks
  const [one, two, three] = f.attacks(330)
  close(one.incoming[0].damage.absorbed, 500)
  close(one.incoming[0].hpAfter, 1)
  close(two.incoming[0].damage.absorbed, 300)
  close(two.incoming[0].damage.taken, 200)
  close(two.incoming[0].hpAfter, 0.96)
  close(three.incoming[0].damage.taken, 500)
  assert.equal(f.st.custom[1304].bet, 3)
  assert.equal(shield(f), 0)
  assert.ok(!f.st.units[0].buffs.some((b) => ['avent:e1', 'avent:res', 'yan:rate'].includes(b.key)))
})
test('multiple shields lose the same damage in parallel and preserve their separate lifetimes', () => {
  const f = fight([1105, 1304, 1104], example)
  f.cast('ult', 2)
  const [a, b] = f.attacks(230)
  const one = a.incoming[0],
    two = b.incoming[0]
  close(one.damage.shieldBefore, 1500)
  close(one.damage.shieldAfter, 500)
  close(one.damage.absorbed, 1000)
  close(one.hpAfter, 1)
  close(two.damage.absorbed, 500)
  close(two.damage.taken, 500)
  close(two.hpAfter, 0.9)
  assert.equal(shield(f), 0)
})
test('March counters on the hit which consumes her last shield, not on the next unshielded hit', () => {
  const f = fight([1001], { ...example, rawDamage: 6000 })
  f.cast('skill')
  close(shield(f), 1900)
  const [one, two] = f.attacks(220)
  close(one.incoming[0].damage.absorbed, 1900)
  close(one.incoming[0].damage.taken, 100)
  close(two.incoming[0].damage.taken, 2000)
  assert.deepEqual(
    f
      .logs()
      .filter((e) => e.action === 'F')
      .map((e) => e.av),
    [100],
  )
})
test('Gepard, Fire Trailblazer, Luocha E2, Moment of Peace and Permansor use caster stats', () => {
  const g = fight([1104], example, { options: { techniques: true }, gear: [wearing(21053)] })
  close(shield(g), (2000 * 0.24 + 150) * 1.12)
  const t = fight([8003], example, { options: { techniques: true } })
  close(shield(t), 2000 * 0.3 + 384)
  const e = fight([8004], example, { gear: [{ eidolon: 2 }] })
  e.cast('basic')
  close(shield(e), 2000 * 0.08 + 107)
  const l = fight([1203], example, { gear: [{ eidolon: 2 }] })
  l.cast('skill')
  close(shield(l), 1000 * 0.18 + 240)
  const dan = fight([1414], example, { gear: [wearing(21053)] })
  const base = shield(dan)
  const p = dan.ctx.members[0].skills.skill.params
  dan.cast('skill')
  close(dan.stats().atk, 1150) // sole team member is his own Bondmate
  close(shield(dan), Math.min((1150 * p[0] + p[1]) * p[3], base + (1150 * p[0] + p[1]) * 1.12))
})
test('an actual equipment shield does not retroactively block the hit that created it', () => {
  const f = fight([1104], example, { gear: [wearing(24002)] })
  const [a, b] = f.attacks(220)
  close(a.incoming[0].damage.taken, 1000)
  close(b.incoming[0].damage.taken, 1000 * 0.88 - 800)
  close(b.incoming[0].damage.absorbed, 800)
})
test('manual post-mitigation loss never spends shield HP', () => {
  const f = fight([1104], { target: 'first', energy: 0, hpLoss: 0.1 })
  f.cast('ult')
  close(f.attacks()[0].incoming[0].hpAfter, 0.9)
  close(shield(f), 1500)
})

test('the 1200 / 1000 / 800 stacked shield example consumes all layers simultaneously in one actual hit', () => {
  const f = fight([1105])
  f.st.units[0].buffs.push(
    ...[1200, 1000, 800].map((value, i) => ({
      key: 'fixture' + i,
      stat: 'shield',
      value,
      stacks: 1,
      remaining: 2,
    })),
  )
  const { damage } = f.attacks()[0].incoming[0]
  close(damage.absorbed, 1000)
  close(damage.shieldAfter, 200)
  assert.deepEqual(
    f.st.units[0].buffs.filter((b) => b.stat === 'shield').map((b) => b.value),
    [200],
  )
})
test('allies below the Pearl talent threshold get mitigation. Her resource only pays for actual blocks', () => {
  const f = fight([1105, 1503])
  f.st.custom[1503].gr = 3
  f.st.custom[1105].hpRatio = 0.5
  const hit = f.attacks()[0].incoming[0]
  close(hit.damage.blocked, 420)
  close(hit.damage.taken, 280)
  close(hit.hpAfter, 0.5 - 280 / 5000)
  const partial = fight([1105, 1503])
  partial.st.custom[1503].gr = 1
  const two = partial.attacks()[0].incoming[0].damage
  close(two.blocked, 200)
  close(two.taken, 800)
})
test('Sam burn goes through the matrix then shields without granting attack energy', () => {
  const f = fight([1105, 1208, 1104], undefined, { options: { techniques: true } })
  f.st.custom[1105].samBurn = { level: 80, raw: 3000, left: 3 }
  f.st.enemy.nextAv = 300
  const energy = f.st.units[1].energy
  f.attacks(110)
  const { burn } = logToArray(f.st.log).find((e) => e.action === 'burn')
  close(burn.amount, 0)
  close(burn.incoming[0].damage.absorbed, 350 * 0.82)
  close(burn.incoming[1].damage.absorbed, 650 * 0.82)
  close(f.st.units[1].energy, energy)
})
test('a lethal trial is reproducible. A pure transfer never counts as an adjacent hit', async () => {
  const { trials, attempt } = await import('../server/trials.js')
  const profile = structuredClone(presets[0].profile)
  profile.team = ['1105', '1208'].map(makeMember)
  profile.enemy = {
    ...profile.enemy,
    count: 1,
    weak: [],
    spd: 160,
    mode: 'normal',
    incoming: { ...example, target: 'aggro', rawDamage: 100000 },
  }
  profile.options.techniques = true
  profile.options.beamWidth = 1
  profile.battle.cycles = 1
  const p = { profile, seed: 7732 }
  const s = trials({ ...p, iterations: 12 })
  assert.equal(s.lethal.length, 12)
  assert.ok(s.incoming.every((h) => h.adjacent === 0))
  const r = attempt({ ...p, index: s.lethal[0] })
  assert.ok(r.byMember.some((m) => m.received?.firstLethal != null))
})

test('the healer and the shield owner are independent. Each barrier scales with its own source', () => {
  for (const [relics, ratio] of [
    [{ set4: '128' }, 1.34],
    [{ set2: '128' }, 1.22],
    [{ set4: '103' }, 1.32],
  ]) {
    const f = fight([1105, 1104], example, {
      stats: [{}, { def: 4000 }],
      gear: [{ relics: { set4: '103' } }, { ...wearing(21053), relics }],
    })
    f.cast('ult', 1)
    close(shield(f, 0), 2400 * ratio)
    close(shield(f, 1), 2400 * ratio)
  }
})

test('Hysilens Zone reduces incoming raw ATK by 15%, but not a manually specified HP payment', () => {
  const f = fight([1105, 1410])
  close(f.attacks()[0].incoming[0].damage.taken, 850)
  const g = fight([1105, 1410], { target: 'first', hpLoss: 0.2, energy: 10 })
  close(g.attacks()[0].incoming[0].hpAfter, 0.8)
})
