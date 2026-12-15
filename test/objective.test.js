import test from 'node:test'
import assert from 'node:assert/strict'
import { makeMember, presets } from '../server/catalog.js'
import { run, rank, weights } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { rankBatches } from '../web/batch.ts'

function pair(targetDamage) {
  const profile = structuredClone(presets[0].profile)
  const ally = makeMember('1202'),
    carry = makeMember('1102')
  profile.team = [carry, ally]
  profile.enemy.mode = 'locked'
  profile.options.techniques = false
  profile.options.beamWidth = 12
  profile.battle.cycles = 1
  if (targetDamage !== undefined) profile.battle.targetDamage = targetDamage
  for (const m of profile.team) {
    m.policy.ultMode = 'off'
    m.statOverrides.spd = m === ally ? 140 : 110
  }
  carry.policy.mode = 'skillFirst'
  return profile
}
function manual(r, goal) {
  let damage = 0
  for (const e of r.timeline) {
    damage += e.damage
    if (damage >= goal) return e.av
  }
  return null
}
const timestamp = (av) => (av == null ? av : Math.round(av * 100) / 100)

test('earliest threshold can beat more damage and still simulates the full requested horizon', () => {
  const time = run(pair(1000))
  const damage = run(pair())
  assert.equal(damage.reachedAt, undefined)
  assert.equal(damage.rotation['1202'], 'E A')
  assert.equal(time.rotation['1202'], 'A A')
  assert.ok(damage.total > time.total)
  assert.equal(time.totalAV, 150)
  assert.ok(Math.abs(time.reachedAt - 6000 / 140) < 1e-8)
  assert.equal(manual(damage, 1000), 90.91)
  assert.equal(manual(time, 1000), 42.86)
})

test('goal-directed search agrees with all four legal sequences on a two-turn problem', () => {
  const profile = pair()
  const choices = ['AA', 'AE', 'EE', 'EA'].map((sequence) => {
    const p = structuredClone(profile)
    Object.assign(p.team[1].policy, { mode: 'sequence', sequence })
    return run(p)
  })
  for (const goal of [1, 1000, 2000, 15000, 21000, 25000, 100000]) {
    profile.battle.targetDamage = goal
    const best = choices
      .map((r) => ({ r, time: manual(r, goal) }))
      .sort((a, b) => (a.time ?? 1e6) - (b.time ?? 1e6) || b.r.total - a.r.total)[0]
    const result = run(profile)
    assert.equal(result.total, best.r.total)
    assert.equal(timestamp(result.reachedAt), best.time)
    assert.equal(manual(result, goal), best.time)
  }
})

test('the threshold is measured at unrounded damage, including time zero and impossible thresholds', () => {
  const p = pair(1)
  p.options.techniques = true
  assert.equal(run(p).reachedAt, 0)
  p.battle.targetDamage = 1e12
  assert.equal(run(p).reachedAt, null)
  for (const n of [0, -1, 0.001, '1000', 1e12 + 1]) assert.throws(() => run(pair(n)))
  const exact = pair(1000)
  const ally = exact.team[1]
  ally.policy.mode = 'basicOnly'
  const first = run(exact).timeline.find((e) => e.damage > 0).damage
  exact.battle.targetDamage = Math.floor(first)
  assert.equal(timestamp(run(exact).reachedAt), 42.86)
  exact.battle.targetDamage = Math.ceil(first)
  assert.equal(timestamp(run(exact).reachedAt), 90.91)
})

test('rank, batched browser order, and weights score the same objective as direct application', async () => {
  const p = pair(1000)
  const ally = p.team[1]
  const variants = Array.from({ length: 35 }, (_, i) => ({
    ...ally,
    statOverrides: { ...ally.statOverrides, atk: i === 34 ? 2500 : 6000, spd: i === 34 ? 185 : 175 - i },
  }))
  const r = rank(p, 1, variants)
  assert.equal(r.rows[0].index, 34)
  assert.ok(r.rows.some((x) => x.total > r.rows[0].total))
  assert.equal(run({ ...p, team: p.team.with(1, variants[34]) }).reachedAt, r.rows[0].reachedAt)
  const browser = await rankBatches(
    p,
    1,
    variants,
    'gear',
    new AbortController().signal,
    async (input) => rank(input.profile, input.slot, input.variants),
    () => {},
  )
  assert.deepEqual(browser, r)
  assert.ok(weights(p, 1).rows.every((row) => Number.isFinite(row.reachedAt)))
})

test('full seeded series report the exact time of each attempt or null for an unsuccessful attempt', () => {
  const p = pair(1800)
  p.team[1].policy.mode = 'basicOnly'
  p.team[1].statOverrides.critRate = 0.5
  p.team[1].statOverrides.critDmg = 1
  const args = { profile: p, seed: 720 }
  const series = trials({ ...args, iterations: 24 })
  assert.equal(series.reachedAt.length, 24)
  assert.ok(new Set(series.reachedAt).size > 1)
  for (const [index, t] of series.reachedAt.entries()) {
    const replay = attempt({ ...args, index })
    assert.equal(t, replay.reachedAt)
    assert.equal(timestamp(t), manual(replay, 1800))
    assert.equal(replay.total, series.totals[index])
  }
})

test('stat weights honor time to threshold before final damage', () => {
  const p = structuredClone(presets[0].profile)
  p.team = [makeMember('1102')]
  p.options.beamWidth = 1
  p.battle = { ...p.battle, cycles: 2, targetDamage: 50 }
  const rows = weights(p, 0).rows
  const crit = rows.find((r) => r.stat === 'critDmg')
  assert.equal(rows[0].stat, 'spd')
  assert.ok(rows[0].reachedAt < crit.reachedAt)
  assert.ok(rows[0].total < crit.total)
})
