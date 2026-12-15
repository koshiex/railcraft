import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { run, clearNode, rank } from '../server/model.js'
import { withNode, withWave } from '../shared/hall.js'
import { totalHP } from '../shared/formation.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, hookApi } from '../vendor/engine2/sim.js'
import { apply } from '../vendor/engine2/overrides/_dot.js'

const node = (key) => withNode(structuredClone(presets[0].profile), catalog.stages, key)
const wave = (key) => catalog.stages.find((w) => w.key === key)
const report = (f, state = f.st) => buildResult(state, f.ctx, [])
function fight(nextPhase = 'embers', cfg = {}, actors = [1105], gear = []) {
  return setup(actors, {
    gear,
    cycles: 2,
    enemy: { count: 1, maxHp: 300, toughness: 300, nextPhase, defeatAll: true, spd: 100, ...cfg },
    options: { details: true },
  })
}
function strike(f, target = 'single', n = 1) {
  const m = f.ctx.members[0],
    hit = { target, dmgType: 'basic', scaling: 'atk', element: 'Thunder', mult: 1 }
  return castSkill(
    f.st,
    f.ctx,
    0,
    { ...m.skills.basic, hits: Array(n).fill(hit), toughness: {}, spCost: 0 },
    'A',
    { noSP: true, noEnergy: true },
  )
}
test('each phase contributes HP, whereas formation count, kill goals and practice battles remain unchanged', () => {
  const p = node('10.1')
  assert.equal(p.enemy.nextWave.foes[0].nextPhase, 'dream')
  assert.equal(totalHP(p.enemy), 2698174)
  assert.equal(totalHP(node('10.2').enemy), 2522967)
  for (const [key, kind, hp] of [
    ['10.1.2', 'dream', 1541814],
    ['11.2.2', 'embers', 3888080],
    ['12.2.2', 'legion', 31005214],
  ]) {
    const enemy = withWave(presets[0].profile, wave(key), 0, false, true).enemy
    assert.equal(enemy.count, 1)
    assert.equal(enemy.nextPhase, kind)
    assert.equal(totalHP(enemy), key === '11.2.2' ? 5287788.8 : hp)
    assert.equal(totalHP({ ...enemy, defeatAll: false }), hp / 2)
  }
  const f = fight('dream', { defeatAll: false })
  strike(f)
  assert.equal(
    report(f).timeline.some((e) => e.action === 'phase'),
    false,
  )
})
test('an overkill and another hit of the same attack stay on the first bar, with no kill energy or stale control', () => {
  const f = fight()
  f.st.av = 40
  f.st.enemy.toughness = 123
  f.st.enemy.debuffs = [
    { key: 'weak', remaining: 2 },
    { key: 'field', persist: true },
  ]
  f.st.enemy.dots = [{ position: 0, remaining: 2 }]
  f.st.shared.exo = 15
  f.st.shared.breakControl = { owner: 0, hit: { element: 'Ice' } }
  f.st.enemy.triggers = [{ owner: 0 }]
  const before = cloneState(f.st)
  strike(f, 'single', 2)
  const a = report(f)
  assert.equal(a.total, 900)
  assert.equal(a.reinforcements.effective, 300)
  assert.equal(a.reinforcements.overkill, 600)
  assert.equal(a.reinforcements.defeats, 0)
  assert.equal(a.reachedAt, null)
  assert.equal(a.byTarget[0].phase, 2)
  assert.equal(a.byTarget[0].hpLeft, 300)
  assert.equal(f.st.units[0].energy, 0)
  assert.equal(f.st.enemy.toughness, 300)
  assert.equal(f.st.enemy.nextAv, 40)
  assert.equal(f.st.enemy.broken, false)
  assert.equal(f.st.shared.exo, 0)
  assert.equal(f.st.shared.breakControl, undefined)
  assert.deepEqual(f.st.enemy.dots, [])
  assert.deepEqual(f.st.enemy.triggers, [])
  assert.deepEqual(
    f.st.enemy.debuffs.map((x) => x.key),
    ['field'],
  )
  assert.equal(a.timeline.at(-1).action, 'phase')
  assert.equal(a.timeline.at(-1).phase.overkill, 600)
  assert.equal(report(f, before).byTarget[0].phase, 1)
  assert.equal(before.enemy.toughness, 123)
  f.st.av = 60
  strike(f)
  const r = report(f)
  assert.equal(r.byTarget[0].hpLeft, 0)
  assert.equal(r.byTarget[0].phase, 2)
  assert.equal(r.reachedAt, 60)
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.reinforcements.effective, 600)
  assert.equal(r.reinforcements.overkill, 750)
  assert.equal(f.st.units[0].energy, 10)
  assert.deepEqual(
    r.timeline.map((t) => t.action),
    ['A', 'phase', 'A', 'defeat'],
  )
})
test('the first activation of the Dream phase grants regular energy, not counters, once before the next attack', () => {
  const f = fight('dream', { spd: 190.08 }, [1105, 1308, 1511, 1102])
  f.st.av = 40
  const counters = [f.st.units[1].energy, f.st.units[2].energy]
  const sp = f.st.sp
  strike(f)
  assert.equal(f.st.sp, sp)
  assert.equal(f.st.units[0].energy, f.ctx.members[0].energyMax)
  assert.equal(f.st.units[3].energy, f.ctx.members[3].energyMax)
  assert.deepEqual([f.st.units[1].energy, f.st.units[2].energy], counters)
  close(f.st.enemy.nextAv, 40 + 10000 / 190.08)
  const event = report(f).timeline.find((e) => e.phase)
  assert.deepEqual(
    event.phase.energy.map((x) => x.charId),
    ['1105', '1102'],
  )
  assert.equal(event.av, 40)
})
test('restores battle armor on the one shared body and never duplicates incoming AoE damage', () => {
  const f = fight('legion', { protection: 'titan' })
  f.st.enemy.armor = 4
  strike(f, 'aoe')
  const r = report(f)
  assert.equal(r.total, 405)
  assert.equal(r.byTarget.length, 1)
  assert.equal(r.reinforcements.goal, 1)
  assert.equal(f.st.enemy.armor, 7)
  assert.deepEqual(r.timeline.at(-1).warArmor, [7])
})
test('phase transfer and a new entry use different Elation Debt rules', () => {
  for (const [eidolon, initial, carry] of [
    [0, 0, 30],
    [5, 0, 30],
    [6, 60, 60],
  ]) {
    const f = fight('embers', {}, [1105, 1511], [{}, { eidolon }])
    strike(f)
    const result = report(f)
    assert.equal(result.byTarget[0].hpLeft, 300 - carry)
    assert.deepEqual(result.byTarget[0].debt, { occupied: carry, entryLoss: initial + carry })
    strike(f)
    assert.equal(report(f).reinforcements.effective, 600 - initial - carry)
  }
})
test('a dying ordinary neighbour is the only defeat when the other target changes phase', () => {
  const other = {
    name: 'side',
    level: 80,
    weak: [],
    spd: 120,
    res: { Thunder: 0 },
    maxHp: 300,
    toughness: 300,
  }
  const f = fight('embers', { count: 2, sides: [other] })
  strike(f, 'aoe')
  assert.equal(report(f).reinforcements.defeats, 1)
  assert.deepEqual(f.st.field.slots, [0])
  assert.equal(f.st.units[0].energy, 10)
  assert.equal(f.st.enemy.toughness, 300)
  assert.equal(f.st.enemy.nextAv, 0)
  strike(f)
  assert.equal(report(f).reinforcements.defeats, 2)
})
test('one volley does not leak into the next bar or credit a team kill', () => {
  const f = fight('embers', { turbulence: 'echo' })
  f.st.echo.charge = 3
  f.st.enemy.nextAv = f.st.units[0].nextAv = 160
  f.st.enemy.damage = f.st.enemy.tracked = f.st.enemy.effective = f.st.dmg = f.st.shared.hpDamage = 297
  advance(f.st, f.ctx)
  const event = report(f).timeline.find((e) => e.action === 'turbulence')
  assert.equal(event.av, 150)
  assert.equal(event.hits.length, 1)
  assert.equal(event.damage, 6)
  assert.equal(report(f).timeline.find((e) => e.phase).phase.overkill, 3)
  assert.equal(report(f).byTarget[0].hpLeft, 300)
  assert.equal(report(f).reinforcements.defeats, 0)
})
test('real stage profile tracks the second phase through the API, solver and public report', () => {
  const p = node('10.1')
  p.battle.cycles = 6
  p.enemy.maxHp = 1
  p.enemy.sides[0].maxHp = 1
  p.enemy.nextWave.foes[0].maxHp = 1
  const r = run(p),
    brief = clearNode(p)
  inspectReport(r, p)
  assert.equal(brief.hp, 4)
  assert.equal(brief.progress, 1)
  // Four reserved Sepulcher slots are separate from the three
  // required victories. This fixture clears both bars before an abduction.
  assert.equal(r.byTarget.length, 7)
  assert.ok(r.byTarget.slice(3).every((t) => t.waiting && t.minion?.spawnHP === 0))
  assert.equal(r.byTarget[2].phase, 2)
  assert.equal(r.reinforcements.goal, 3)
  assert.equal(r.reinforcements.defeats, 3)
  const event = r.timeline.find((t) => t.action === 'phase')
  assert.equal(event.wave, 2)
  assert.equal(event.phase.kind, 'dream')
  assert.equal(event.position, 2)
  assert.ok(event.phase.energy.length)
  assert.equal(rank(p, 0, [p.team[0]]).rows[0].spentCycles, r.spentCycles)
})

test('a lethal tick consumes the first turn, clears the DoT and gives the Dream boss its scripted activation', () => {
  const f = fight('dream', { spd: 125 })
  f.st.units[0].nextAv = 100
  f.ctx.members[0].policy.ultMode = 'never'
  apply(hookApi(f.st, f.ctx, 0), 'Thunder', 0, 1, 2)
  advance(f.st, f.ctx)
  const r = report(f)
  assert.deepEqual(
    r.timeline.map((t) => t.action),
    ['DoT', 'phase'],
  )
  assert.equal(r.byTarget[0].hpLeft, 300)
  assert.equal(f.st.enemy.nextAv, 160)
  assert.equal(f.st.enemy.dots.length, 0)
  assert.equal(r.reinforcements.defeats, 0)
})
test('Argenti and Jade do not receive a spawn bonus from the next bar of the same boss', () => {
  const f = fight('legion', {}, [1105, 1302, 1314])
  const energy = f.st.units[1].energy,
    assets = f.st.custom[1314].assets
  strike(f)
  assert.equal(f.st.enemy.phase, 2)
  assert.equal(f.st.units[1].energy, energy)
  assert.equal(f.st.custom[1314].assets, assets)
})
