import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, hookApi } from '../vendor/engine2/sim.js'
import { consumeHp } from '../vendor/engine2/health.js'
import { run } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { makeMember, presets } from '../server/catalog.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const cone = (id, superimposition = 1) => ({ lightcone: { id: String(id), superimposition } })
const wave = { name: 'Волна 2', level: 80, maxHp: 1e7, weak: [], res: {}, toughness: 300, spd: 100 }
function opening(ids, startHpPct, gear = [], options = {}) {
  const b = setup(ids, { startHpPct, gear, stats: ids.map(() => ({ hp: 4000, spd: 220 })), ...options })
  const view = () => buildResult(b.st, b.ctx).byMember
  return { ...b, view }
}
test('Injured slots initialise HP without fake loss, counters, Blade charge or combat start damage', () => {
  const b = opening([1205, 1404, 1408, 1105], [0.6, 0.55, 0.4, 0])
  assert.deepEqual(
    b.view().map((m) => m.hpRatio),
    [0.6, 0.55, 0.4, 1 / 4000],
  )
  assert.deepEqual(
    b.view().map((m) => m.initialHpRatio),
    [0.6, 0.55, 0.4, 1 / 4000],
  )
  assert.deepEqual(
    b.view().map((m) => m.openingHpRatio),
    [0.6, 0.55, 0.4, 1 / 4000],
  )
  assert.equal(b.st.custom[1205].tally, 0)
  assert.equal(b.st.custom[1205].charge, 0)
  assert.equal(b.st.custom[1404].charge, 0)
  assert.equal(b.st.dmg, 0)
  assert.equal(
    b.view().some((x) => x.received || x.healing),
    false,
  )
})
test('Entry cones restore a fraction of missing HP from all living team members, even below a trigger threshold', () => {
  for (const [id, rank, frac] of [
    [21023, 1, 0.3],
    [21023, 5, 0.5],
    [23011, 1, 0.8],
    [23011, 5, 1],
  ]) {
    for (const slot of [0, 1]) {
      const ids = slot ? [1105, 1104] : [1104, 1105]
      const b = opening(ids, [0.8, 0.4], slot ? [{}, cone(id, rank)] : [cone(id, rank)])
      const [a, c] = b.view()
      close(a.hpRatio, 0.8 + 0.2 * frac)
      close(c.hpRatio, 0.4 + 0.6 * frac)
      close(a.openingHpRatio, a.hpRatio)
      close(c.openingHpRatio, c.hpRatio)
      close(b.view()[slot].restored, 3200 * frac)
      close(b.view()[slot].healing, 3200 * frac)
    }
  }
  const wrong = opening([1105], [0.3], [cone(21023)])
  close(wrong.view()[0].hpRatio, 0.3)
  const stacked = opening([1104, 1001], [0.5, 1], [cone(21023), cone(23011)])
  close(stacked.view()[0].hpRatio, 1 - 0.5 * 0.7 * 0.2)
})
test('Wildfire only heals on the first wave, Shut Her Eyes heals each time. Damage between waves is retained', () => {
  for (const [id, expected] of [
    [21023, 0.55],
    [23011, 0.96],
  ]) {
    const b = opening([1105, 1104], [0.5, 1], [{}, cone(id)], {
      enemy: { maxHp: 1, defeatAll: true, nextWave: { mode: 'normal', foes: [wave] } },
    })
    consumeHp(hookApi(b.st, b.ctx, 0), 0, 0.1)
    b.cast('basic')
    advance(b.st, b.ctx)
    assert.ok(b.st.transition)
    close(b.view()[0].hpRatio, expected)
  }
})
test('Starting HP is optional, validated and replayable in the normal engine, search and trials', () => {
  const p = structuredClone(presets[0].profile)
  p.enemy.attacks = 'off'
  p.team = [makeMember('1105'), { ...makeMember('1104'), ...cone(21023) }]
  p.battle.cycles = 1
  p.options.techniques = false
  const r = run(p)
  for (const bad of [[], [1, 1, 1, 1, 1], [1.001], [-0.1], [null], ['0.2'], 0.4])
    assert.throws(() => run({ ...p, battle: { ...p.battle, startHpPct: bad } }))
  p.battle.startHpPct = [0.4]
  const injured = run(p)
  inspectReport(injured, p)
  close(injured.byMember[0].hpRatio, 0.58)
  close(injured.byMember[1].hpRatio, 1)
  assert.equal(r.byMember[0].hpRatio, 1)
  const opts = { profile: p, seed: 2525 }
  const t = trials({ ...opts, iterations: 4 })
  for (let index = 0; index < 4; index++) {
    const replay = attempt({ ...opts, index })
    assert.equal(replay.total, t.totals[index])
    close(replay.byMember[0].initialHpRatio, 0.4)
    close(replay.byMember[0].hpRatio, 0.58)
  }
})

test('Opening health powers both self and team priority rules after first-wave healing', () => {
  for (const [when, id] of [
    ['ownHP', '1002'],
    ['allyHP', '1104'],
  ]) {
    const p = structuredClone(presets[0].profile)
    p.options.techniques = false
    p.battle.cycles = 1
    p.battle.startHpPct = [0.4, 1]
    p.team = [makeMember('1002'), makeMember('1104')]
    for (const m of p.team) {
      m.policy = {
        ...m.policy,
        mode: m.charId === id ? 'priority' : 'basicOnly',
        ultMode: 'off',
        rules: [{ when, value: 40, action: 'E' }],
        fallback: 'A',
      }
      m.statOverrides = { spd: 100 }
      m.lightcone = null
    }
    assert.equal(run(p).rotation[id], 'E')
    Object.assign(p.team[1], cone(21023))
    assert.equal(run(p).rotation[id], 'A')
  }
})

test('Opening recovery is itemized for caster and recipients and retains absolute HP through the original-position remap', () => {
  const p = structuredClone(presets[0].profile)
  p.team = [makeMember('1002'), { ...makeMember('1104'), ...cone(21023) }]
  p.options.techniques = false
  p.battle.cycles = 1
  p.battle.startHpPct = [0.4, 0.8]
  p.enemy.maxHp = 300000
  p.enemy.defeatAll = true
  const r = run(p)
  const e = r.timeline.find((e) => e.heals?.length)
  assert.ok(e)
  assert.equal(e.av, 0)
  assert.equal(e.heals.length, 2)
  for (const [i, h] of e.heals.entries()) {
    assert.equal(h.source, '1104')
    assert.equal(h.target, p.team[i].charId)
    const before = h.max * p.battle.startHpPct[i]
    close(h.before, before)
    close(h.healing, 0.3 * (h.max - before))
    close(h.restored, h.healing)
    close(h.after, before + h.restored)
  }
})
