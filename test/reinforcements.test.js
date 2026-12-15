import test from 'node:test'
import assert from 'node:assert/strict'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import {
  advance,
  buildContext,
  cloneState,
  hookApi,
  initialState,
  logToArray,
  startBattle,
  buildResult,
} from '../vendor/engine2/sim.js'
import { hpFraction } from '../vendor/engine2/overrides/_erudition.js'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { close } from '../test-support/battle.js'

function profile(ids = ['1105'], enemy = {}) {
  const base = presets[0].profile
  return {
    ...base,
    team: ids.map((id) => {
      const m = makeMember(id)
      return {
        ...m,
        relics: null,
        lightcone: null,
        eidolon: 0,
        policy: { ...m.policy, mode: 'basicOnly', ultMode: 'off' },
        statOverrides: { atk: 1000, critRate: 0, spd: 100, energyRegen: 0.25 },
      }
    }),
    options: { ...base.options, techniques: false, critMode: 'never' },
    battle: { ...base.battle, cycles: 2, startEnergyPct: 0 },
    enemy: {
      ...base.enemy,
      mode: 'normal',
      level: 80,
      spd: 125,
      count: 1,
      maxHp: 100,
      weak: [],
      toughness: 120,
      reinforcements: { energy: 10 },
      ...enemy,
    },
  }
}
function battle(p = profile()) {
  const ctx = buildContext(DATA, p, OVERRIDES)
  const st = startBattle(initialState(ctx), ctx)
  return {
    ctx,
    st,
    api: (i = 0) => hookApi(st, ctx, i),
    log: () => logToArray(st.log),
    stats: () => buildResult(st, ctx).byTarget,
  }
}
const hit = (ref, position = 0) => ({ scaling: 'true', dmgType: 'basic', mult: 1, ref, position })
const shoot = (api, ...hits) =>
  api.cast(
    { ...api.skillOf('basic'), hits, toughness: {}, effects: [] },
    { code: 'A', noSP: true, noEnergy: true },
  )

test('reinforcements require max HP and a supported base energy reward', () => {
  for (const energy of [5, 10]) {
    const p = profile(undefined, { reinforcements: { energy } })
    validateProfile(p, catalog)
    delete p.enemy.maxHp
    assert.throws(() => validateProfile(p, catalog), /HP/)
  }
  for (const energy of [-1, 0, 4, 11, '5'])
    assert.throws(() => validateProfile(profile(undefined, { reinforcements: { energy } }), catalog))
})
test('a multi-hit lethal action replaces the target once and excess damage stays on the old one', () => {
  const b = battle()
  const a = b.api()
  shoot(a, hit(30))
  close(hpFraction(a), 0.7)
  const before = cloneState(b.st)
  shoot(a, hit(70), hit(250))
  assert.equal(b.log().filter((e) => e.action === 'defeat').length, 1)
  assert.equal(a.unit.energy, 12.5)
  assert.deepEqual(b.stats()[0], {
    position: 0,
    breaks: 0,
    hpLeft: 100,
    damage: 350,
    defeats: 1,
    effective: 100,
    overkill: 250,
  })
  close(hpFraction(a), 1)
  shoot(a, hit(20))
  close(hpFraction(a), 0.8)
  assert.equal(b.stats()[0].hpLeft, 80)
  assert.equal(b.stats()[0].effective, 120)
  assert.equal(before.enemy.damage, 30)
  assert.equal(before.units[0].energy, 0)
  shoot(hookApi(before, b.ctx, 0), hit(71))
  assert.equal(buildResult(before, b.ctx).byTarget[0].overkill, 1)
  assert.equal(b.stats()[0].overkill, 250)
})
test('the replacement resets only defeated positions including control and DoT, and restarts a normal turn interval', () => {
  const b = battle(profile(undefined, { count: 3, reinforcements: { energy: 5 } }))
  const a = b.api()
  b.st.shared.exoMax = 45
  for (let j = 0; j < 3; j++) {
    Object.assign(a.enemy(j), { nextAv: 200, toughness: 0, broken: true, turns: 1 })
    Object.assign(j ? a.enemy(j) : b.st.shared, {
      exo: 23,
      breakControl: { owner: 0, hit: { element: 'Ice' } },
    })
    a.addDebuff({ key: 'local', stat: 'vuln', value: 0.1 }, j)
    a.addDebuff({ key: 'field', stat: 'vuln', value: 0.2, persist: true }, j)
    a.enemy().dots.push({ position: j, key: 'd' + j, owner: 0, remaining: 2 })
  }
  b.st.av = 25
  shoot(a, hit(102), hit(40, 1), hit(101, 2))
  assert.deepEqual(
    b.stats().map((t) => t.hpLeft),
    [100, 60, 100],
  )
  assert.deepEqual(
    b.stats().map((t) => t.defeats),
    [1, 0, 1],
  )
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.action === 'defeat')
      .map((x) => x.position),
    [0, 2],
  )
  assert.equal(a.unit.energy, 12.5)
  for (const j of [0, 2]) {
    const e = a.enemy(j)
    assert.equal(e.nextAv, 105)
    assert.equal(e.toughness, 120)
    assert.equal(e.broken, false)
    assert.deepEqual(
      e.debuffs.map((x) => x.key),
      ['field'],
    )
    const extra = j ? e : b.st.shared
    assert.equal(extra.exo, 0)
    assert.equal(extra.breakControl, undefined)
  }
  assert.equal(a.enemy(1).nextAv, 200)
  assert.equal(a.enemy(1).exo, 23)
  assert.equal(a.enemy(1).debuffs.length, 2)
  assert.deepEqual(
    a.enemy().dots.map((x) => x.key),
    ['d1'],
  )
})
test('a final DoT tick grants energy to its own author and suppresses the defeated enemy action', () => {
  const b = battle(profile(['1105', '1106'], { incoming: { target: 'first', hpLoss: 0.3, energy: 15 } }))
  const a = b.api()
  a.enemy().dots.push({
    position: 0,
    key: 'd',
    owner: 1,
    remaining: 1,
    name: 'Тест',
    hit: { scaling: 'atk', dmgType: 'dot', element: 'Ice', mult: 2, position: 0 },
  })
  let dots
  b.ctx.members[0].hooks = {
    ...b.ctx.members[0].hooks,
    onDefeat(api) {
      dots = api.enemy().dots.length
    },
  }
  advance(b.st, b.ctx)
  const evt = b.log().find((e) => e.action === 'defeat')
  assert.equal(evt?.charId, '1106')
  assert.equal(evt.defeat.type, 'dot')
  assert.equal(dots, 1)
  assert.equal(a.unit.energy, 0)
  assert.equal(b.api(1).unit.energy, 12.5)
  assert.equal(
    b.log().some((e) => e.incoming),
    false,
  )
  assert.equal(a.enemy().nextAv, 160)
})
test('special resources never receive ordinary kill energy', () => {
  for (const id of ['1308', '1220', '1506', '1511', '1407', '1415', '1408']) {
    const b = battle(profile([id]))
    const a = b.api(),
      before = a.unit.energy
    shoot(a, hit(150))
    assert.equal(b.log().find((e) => e.action === 'defeat')?.defeat.energy, 0, id)
    if (id === '1308') assert.equal(a.unit.energy, before)
  }
})
test('the canonical report includes raw totals and a reconciled effective tally only when requested', () => {
  for (const count of [1, 3, 5]) {
    const p = profile(undefined, { count })
    const r = run(p)
    inspectReport(r)
    assert.ok(r.reinforcements.defeats >= 2)
    assert.equal(r.reinforcements.defeats, r.timeline.filter((t) => t.defeat).length)
    close(r.total, r.reinforcements.effective + r.reinforcements.overkill)
    assert.equal(r.byTarget[0].hpLeft, p.enemy.maxHp)
    assert.ok(r.byTarget.slice(1).every((t) => !t.defeats))
    delete p.enemy.reinforcements
    const ordinary = run(p)
    assert.equal(ordinary.reinforcements, undefined)
    assert.equal(ordinary.byTarget[0].hpLeft, 0)
    assert.equal(
      ordinary.timeline.some((t) => t.defeat),
      false,
    )
  }
})

test('defeat objective and damage target are exclusive, with a bounded default for continuous waves', () => {
  const p = profile()
  assert.equal(validateProfile(p, catalog).enemy.reinforcements.goal, 30)
  for (const goal of [0, 101, 0.5]) {
    p.enemy.reinforcements.goal = goal
    assert.throws(() => validateProfile(p, catalog))
  }
  p.enemy.reinforcements.goal = 5
  p.battle.targetDamage = 100
  assert.throws(() => validateProfile(p, catalog), /одну цель/)
})
test('a self-sustaining Argenti ult chain stops at the requested number including AV zero', () => {
  const p = profile(['1302'], { count: 5, maxHp: 10, reinforcements: { energy: 10, goal: 67 } })
  p.team[0].policy.ultMode = 'asap'
  p.team[0].statOverrides.energyRegen = 0.194
  p.battle.startEnergyPct = 0.5
  p.battle.cycles = 1
  const r = run(p)
  inspectReport(r)
  assert.equal(r.reachedAt, 0)
  assert.equal(r.reinforcements.goal, 67)
  assert.equal(r.reinforcements.defeats, 70)
  assert.equal(r.reinforcements.effective, 700)
  assert.equal(r.byMember[0].turns, 0)
  assert.equal(r.timeline.filter((e) => e.action === 'Q').length, 14)
  assert.ok(r.timeline.every((e) => e.av === 0))
})
test('a defeat threshold stops action selection before extra turns and end-of-battle ultimates', () => {
  const p = profile(['1102'], { maxHp: 1, reinforcements: { energy: 5, goal: 1 } })
  const r = run(p)
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.timeline.filter((e) => e.resurgence).length, 0)
  assert.equal(r.reachedAt, r.timeline.find((e) => e.defeat).av)
  p.enemy.maxHp = 500000
  const long = run(p)
  assert.equal(long.reachedAt, null)
  assert.equal(long.reinforcements.defeats, 0)
  assert.equal(long.reinforcements.effective, long.total)
})

test('the Herta and Himeko example exposes a real finite objective in the catalog and in trial replays', async () => {
  const p = presets.find((s) => s.profile.enemy.reinforcements)?.profile
  assert.ok(p)
  assert.ok(p.team.some((m) => m.charId === '1013') && p.team.some((m) => m.charId === '1003'))
  const { trials, attempt } = await import('../server/trials.js')
  const r = run(p)
  inspectReport(r)
  assert.ok(r.reinforcements.defeats >= r.reinforcements.goal)
  const args = { profile: p, seed: 1357 }
  const s = trials({ ...args, iterations: 8 })
  assert.equal(s.baseline, r.total)
  assert.equal(s.reinforcements.goal, r.reinforcements.goal)
  for (const index of [0, 3, 7]) {
    const tr = attempt({ ...args, index })
    inspectReport(tr)
    assert.equal(tr.reachedAt, s.reachedAt[index])
    assert.equal(tr.reinforcements.defeats, s.reinforcements.defeats[index])
    assert.equal(tr.reinforcements.effective, s.reinforcements.effective[index])
  }
  const avg = (a) => Math.round((a.reduce((n, x) => n + x, 0) / 8) * 100) / 100
  assert.equal(s.reinforcements.meanEffective, avg(s.reinforcements.effective))
  assert.equal(s.reinforcements.meanDefeats, avg(s.reinforcements.defeats))
})

test('a gear upgrade that only adds overkill cannot outrank a faster clear or win a paired attempt', async () => {
  const { rank, weights } = await import('../server/model.js')
  const { paired } = await import('../web/series.ts')
  const p = profile(['1105'], { attacks: 'off', maxHp: 7, reinforcements: { energy: 10, goal: 1 } })
  const variants = [
    { atk: 10000, spd: 50 },
    { atk: 500, spd: 200 },
    { atk: 3000, spd: 100 },
  ].map((s) => ({ ...p.team[0], statOverrides: { ...p.team[0].statOverrides, ...s } }))
  const rows = rank(p, 0, variants).rows
  assert.deepEqual(
    rows.map((x) => x.index),
    [1, -1, 2, 0],
  )
  assert.ok(rows.at(-1).total > rows[0].total)
  for (const row of rows) {
    assert.equal(row.difference, 0)
    assert.equal(row.delta, 0)
    assert.equal(row.reinforcements.effective, 7)
  }
  const w = weights(p, 0)
  assert.ok(w.rows.every((x) => x.reinforcements.effective === 7))
  const sample = (x) => ({
    totals: [x.total, x.total],
    reachedAt: [x.reachedAt, null],
    reinforcements: { effective: [7, 7] },
  })
  const result = paired(sample(rows.at(-1)), sample(rows[0]))
  assert.equal(result.wins, 1)
  assert.equal(result.ties, 1)
  assert.equal(result.delta, 0)
})
