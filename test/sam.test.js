import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState } from '../vendor/engine2/sim.js'
import { catalog, presets } from '../server/catalog.js'
import { clearNode, run, rank } from '../server/model.js'
import { withNode } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const maxHp = 1752061,
  base = 158.4
function fight(opt = {}) {
  return setup([1105], {
    stats: [{ atk: 3000 }],
    options: { details: true },
    cycles: 5,
    enemy: {
      level: 90,
      spd: base,
      toughness: 600,
      maxHp,
      defeatAll: true,
      behavior: 'sam',
      allowBreak: true,
      weak: ['Physical', 'Thunder'],
      ...opt,
    },
  })
}
function action(f, cost = 1, { bar = 0, attack = true, n = 1, refund = 0, squama = 0, extra = false } = {}) {
  const hit = {
    scaling: 'atk',
    element: 'Thunder',
    target: 'single',
    dmgType: cost ? 'skill' : 'basic',
    mult: 1 / n,
  }
  const hits = attack ? Array(n).fill(hit) : []
  if (extra) hits.push({ ...hit, additional: true, dmgType: 'additional', mult: 0.5 })
  const skill = {
    ...f.ctx.members[0].skills.basic,
    slot: cost ? 'enhancedBasic' : 'basic',
    hits,
    spGain: refund,
    spCost: cost,
    toughness: { main: bar },
    energyGain: 0,
  }
  return castSkill(f.st, f.ctx, 0, skill, cost ? 'E' : 'A', { squamaUsed: squama })
}
function until(f, at) {
  f.st.units[0].nextAv = at
  advance(f.st, f.ctx)
  return buildResult(f.st, f.ctx, [])
}
test('Sam 3024020 action pairs and own HP expenditure follow 4.7 AI, without dealing player damage', () => {
  const f = fight()
  const r = until(f, 220)
  const events = r.timeline.filter((e) => e.action === 'enemy')
  assert.equal(events.length, 4)
  const turns = [
    [63.131313, [2], base, 0],
    [126.262626, [4, 2], 237.6, 0.04],
    [168.350168, [1, 5], 237.6, 0.06],
    [210.43771, [3, 2], 237.6, 0.08],
  ]
  for (const [i, [at, skills, speed, loss]] of turns.entries()) {
    const e = events[i]
    close(e.av, at)
    assert.deepEqual(e.sam.skills, skills)
    close(e.sam.spd, speed)
    close(e.sam.selfLoss, maxHp * loss)
  }
  close(r.byTarget[0].hpLeft, 1611896.12)
  close(r.byTarget[0].selfLoss, 0.08 * maxHp)
  close(r.reinforcements.selfLoss, 0.08 * maxHp)
  assert.equal(r.reinforcements.effective, 0)
  assert.equal(r.total, 0)
  assert.equal(f.st.enemy.samEnergy, 5)
  assert.equal(f.st.units[0].energy, 0)
})
test('Sam protects weakness until the second activation, unless a fixed scenario was requested', () => {
  for (const t of [0, 80]) {
    const f = fight({ turbulence: 'echo' })
    if (t) until(f, t)
    const a = action(f, 0, { bar: 600 })
    close(a.damage, 1928.571429)
    assert.equal(f.st.enemy.toughness, 600)
    assert.equal(f.st.enemy.broken, false)
  }
  for (const cfg of [{ allowBreak: false }, { alwaysBroken: true }, { behavior: undefined }]) {
    const f = fight(cfg)
    const r = until(f, 180)
    assert.ok(!r.timeline.some((e) => e.sam))
    close(r.byTarget[0].hpLeft, maxHp)
    close(f.st.enemy.spdCur, base)
  }
})
test('a paid strike spends actual SP once, gives one fixed Fire rider, and ignores additional damage', () => {
  const f = fight()
  until(f, 150)
  const a = action(f, 1, { n: 3, bar: 60, extra: true })
  assert.equal(a.hits.length, 5)
  assert.equal(a.hits.at(-1).element, 'Fire')
  assert.equal(a.hits.at(-1).type, 'additional')
  close(a.hits.at(-1).dmg, 385.714286)
  close(a.damage, 1285.714286 * 1.8)
  assert.equal(f.st.enemy.samEnergy, 4)
  assert.equal(f.st.enemy.toughness, 540)
  const b = action(f, 1, { attack: false })
  assert.equal(b.damage, 0)
  assert.equal(f.st.enemy.samEnergy, 4)
  action(f, 3, { squama: 2 })
  assert.equal(f.st.enemy.samEnergy, 3)
  action(f, 2, { refund: 1 })
  assert.equal(f.st.enemy.samEnergy, 1)
})
test('zero Molten Energy opens a single +50% vulnerability window. Break delay preserves the distance and refills the raised cap', () => {
  const f = fight({ turbulence: 'echo', extraVuln: 0.2 })
  f.ctx.battle.maxSP = 8
  until(f, 150)
  const branch = cloneState(f.st)
  action(f, 3)
  const last = action(f, 2)
  close(last.damage, 1285.714286 * 1.2 * 1.3)
  assert.equal(last.sam.end, 'energy')
  assert.equal(last.sam.restored, 8)
  assert.equal(f.st.sp, 8)
  assert.equal(f.st.enemy.toughness, 0)
  assert.equal(f.st.enemy.broken, true)
  assert.equal(f.st.enemy.breaks, 1)
  assert.equal(f.st.enemy.spdCur, base)
  close(f.st.enemy.nextAv, 193.30808081)
  assert.equal(branch.enemy.samEnergy, 5)
  close(branch.enemy.nextAv, 168.350168)
  close(action(f, 0).damage, 3642.857143)
  const a = action(f, 1)
  assert.equal(f.st.sp, 7)
  assert.equal(a.hits.length, 1)
  f.st.pending = null
  until(f, 195)
  assert.equal(f.st.enemy.toughness, 600)
  assert.equal(f.st.enemy.broken, false)
  close(action(f, 0, { bar: 600 }).damage, 2314.285714)
  assert.equal(f.st.enemy.toughness, 600)
})
test('a real weakness break triggers exactly one break, retains its element, and does not require Molten Energy depletion', () => {
  const f = fight()
  until(f, 150)
  const a = action(f, 1, { bar: 600 })
  assert.equal(a.sam.end, 'break')
  assert.equal(f.st.sp, 5)
  assert.equal(f.st.enemy.breaks, 1)
  close(f.st.enemy.nextAv, 193.30808)
  assert.equal(a.hits.filter((x) => x.type === 'break').length, 1)
  assert.equal(f.st.enemy.dots.length, 1)
})
test('own HP expenditure cannot cause a kill. Lethal damage does not give SP back', () => {
  const f = fight({ maxHp: 100 })
  f.st.enemy.damage = f.st.enemy.tracked = f.st.enemy.effective = f.st.dmg = f.st.shared.hpDamage = 98
  const r = until(f, 220)
  assert.equal(r.byTarget[0].hpLeft, 1)
  assert.equal(r.reachedAt, null)
  action(f, 5)
  const report = buildResult(f.st, f.ctx, [])
  assert.equal(f.st.sp, 0)
  assert.equal(report.reinforcements.defeats, 1)
  assert.equal(report.reinforcements.effective, 99)
  assert.equal(report.reinforcements.selfLoss, 1)
})
test('the second wave starts with a fresh Sam and contributes actual HP lost to floor progress', () => {
  const p = withNode(presets[0].profile, catalog.stages, '10.2')
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.battle.cycles = 2
  p.options.beamWidth = 3
  const r = run(p)
  inspectReport(r, p)
  assert.ok(r.reinforcements.selfLoss > 0)
  assert.equal(r.reinforcements.selfLoss, r.byTarget[2].selfLoss)
  const timeline = r.timeline.filter((e) => e.sam && e.action === 'enemy')
  assert.equal(timeline[0].wave, 2)
  assert.deepEqual(timeline[0].sam.skills, [2])
  const brief = clearNode(p)
  assert.equal(brief.selfLoss, r.reinforcements.selfLoss)
  close(brief.progress, (brief.effective + brief.entryLoss + brief.selfLoss) / brief.hp)
  assert.equal(rank(p, 0, [p.team[0]]).baseline, r.total)
})

test('real casts distinguish Squama, paid attacks and separate enhancement skills', () => {
  for (const [id, squama, spent] of [
    [1213, 0, 3],
    [1213, 2, 1],
    [1015, 0, 2],
    [1205, 0, 0],
    [1201, 0, 0],
    [1306, 0, 0],
  ]) {
    const f = setup([id], {
      options: { details: true },
      enemy: { behavior: 'sam', level: 90, spd: base, toughness: 600, allowBreak: true, weak: [], maxHp },
    })
    f.st.units[0].nextAv = 140
    if (squama) f.st.custom[id].squama = squama
    const e = f.act()
    assert.equal(e.sam.spent ?? 0, spent, id + ' spent')
    assert.equal(e.sam.energy, 5 - spent)
    assert.equal(e.hits.filter((h) => h.note === 'Горящие очки навыков').length, spent ? 1 : 0)
  }
})

test('Depleting Molten Energy restores the correct Fugue bar when the boss replaces a weaker opponent', () => {
  const f = setup([1105, 1225], {
    options: { details: true },
    stats: [{ spd: 40 }, { spd: 40 }],
    enemy: {
      toughness: 360,
      weak: [],
      level: 90,
      spd: 115,
      maxHp: 1,
      defeatAll: true,
      allowBreak: true,
      nextWave: {
        mode: 'normal',
        foes: [
          {
            level: 90,
            name: 'Сэм',
            spd: base,
            toughness: 600,
            maxHp,
            behavior: 'sam',
            weak: ['Physical', 'Thunder'],
            res: {},
          },
        ],
      },
    },
  })
  action(f, 0)
  f.st.units[1].nextAv = 300
  until(f, 150)
  assert.ok(f.st.transition)
  assert.equal(f.st.enemy.samEnergy, 5)
  action(f, 3)
  const end = action(f, 2)
  assert.equal(end.sam.end, 'energy')
  close(f.st.shared.exoMax, 144)
  close(f.st.shared.exo, 240)
})
