import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration, report } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { beaconFactor } from '../vendor/engine2/beacon.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { targetAt } from '../vendor/engine2/targets.js'

const lighthouse = 8033020
const guardian = 8032040
const ids = [1105, 1101, 1106, 1209]

function hall() {
  const stage = catalog.stages.find((s) => s.key === '7.2.2')
  return configuration(withWave(presets[0].profile, stage, 0, false, true)).enemy
}

function fixture(enemy = hall(), spd = 10) {
  const { st, ctx } = setup(ids, {
    enemy,
    cycles: 4,
    stats: ids.map(() => ({ spd, hp: 100000, def: 1000, energyRegen: 0, effectRes: 1 })),
    options: { details: true },
  })
  const view = () => combatView(st, ctx)
  const locate = (id) => view().foes.findIndex((f) => f.cfg.attackId === id)
  const target = (id) => targetAt(st, locate(id))
  function until(av) {
    st.pending = null
    for (const u of st.units) u.nextAv = av
    advance(st, ctx)
    return logToArray(st.log)
  }
  function strike(position, count = 1, mult = 1, bar = 0) {
    const h = { dmgType: 'basic', element: 'Fire', scaling: 'atk', mult, position, target: 'single' }
    const skill = {
      ...ctx.members[0].skills.basic,
      hits: Array(count).fill(h),
      toughness: { main: bar, focus: position, ignoreWeaknessRatio: 1 },
      spCost: 0,
    }
    castSkill(st, ctx, 0, skill, 'A', { noSP: true, noEnergy: true })
    return logToArray(st.log).findLast((e) => e.action === 'A')
  }
  function checked() {
    const r = report(ctx.cfg, { ...buildResult(st, ctx), search: {} })
    inspectReport(r)
    return r
  }
  return { st, ctx, view, locate, target, until, strike, checked }
}

// https://starrail.honeyhunterworld.com/lighthouse-enemy/?lang=EN
// 8033020 lists First Turn Delay 0%. Summon and preparation cost no AV.
test('Lighthouse acts at wave entry even if the party would outrun its regular interval', () => {
  const f = fixture(hall(), 200)
  assert.equal(f.target(lighthouse).nextAv, 0)
  const log = f.until(1)
  assert.deepEqual(
    log.filter((e) => e.enemyMove).map((e) => [e.av, e.enemyMove.id]),
    [
      [0, 803302002],
      [0, 803302003],
      [0, 803204004],
    ],
  )
  const hit = log.find((e) => e.incoming)?.incoming[0]
  assert.equal(hit.regeneration.base, 5)
  close(f.target(lighthouse).nextAv, 10000 / 172.8)
  f.checked()
})

// MoC 1037, wave 7.2.2. Lighthouse 172.8 SPD, Guardian 132 SPD.
// Monster_W4_Claymore_04_Skill02 and Monster_W5_Guardian_00_DoubleStrike.
test('Lighthouse fills three free positions. Its Guardians first hit at 0, 0.2, 0.6 intervals and then strike twice', () => {
  const f = fixture()
  const log = f.until(100)
  const joins = log.find((e) => e.arrivals)
  assert.equal(joins.av, 0)
  assert.equal(joins.arrivals.length, 3)
  const first = log.filter((e) => e.enemyMove?.id === 803204004)
  assert.deepEqual(
    first.map((e) => e.position),
    joins.arrivals.map((a) => a.position),
  )
  for (const [i, ratio] of [0, 0.2, 0.6].entries()) {
    const hit = first[i]
    close(hit.av, (ratio * 10000) / 132)
    assert.equal(hit.incoming[0].regeneration.base, 5)
    assert.equal(hit.enemyMove.scale, 1.5)
    assert.equal(joins.arrivals[i].hp, 29111)
  }
  const pair = log.filter((e) => e.position === first[0].position && e.av > first[0].av && e.av < 100)
  assert.deepEqual(
    pair.map((e) => e.enemyMove.id),
    [803204001, 803204002],
  )
  close(pair[0].av, 10000 / 132)
  assert.equal(pair[0].av, pair[1].av)
  assert.equal(pair[0].incoming[0].charId, pair[1].incoming[0].charId)
  assert.deepEqual(
    pair.map((e) => e.incoming[0].regeneration.base),
    [5, 10],
  )
  assert.deepEqual(
    pair.map((e) => e.enemyMove.scale),
    [1.5, 2],
  )
  f.checked()
})

test('a charged Lighthouse on the flank protects all enemies. Strike reductions count actions, not hits', () => {
  const f = fixture()
  f.until(1)
  const p = f.locate(lighthouse)
  assert.equal(p, 1)
  const leader = f.target(lighthouse)
  const snapshot = cloneState(f.st)
  close(beaconFactor(f.st, f.view()), 0.4)
  const bar = f.st.enemy.toughness
  const other = f.strike(0, 1, 1, 30)
  close(other.hits[0].factors.final, 0.4)
  assert.equal(f.st.enemy.toughness, bar)
  assert.equal(leader.levels, 12)
  const first = f.strike(p, 5)
  assert.deepEqual(first.beacon, { source: 1, levels: 11 })
  for (const hit of first.hits) close(hit.factors.final, 0.4)
  close(beaconFactor(f.st, f.view()), 0.45)
  assert.equal(targetAt(snapshot, p).levels, 12)
  const guardianHit = f.until(20).find((e) => e.enemyMove?.id === 803204004 && e.av > 1)
  assert.deepEqual(guardianHit.beacon, { source: 1, levels: 12 })
  assert.equal(leader.levels, 12)
  f.until(54)
  assert.equal(leader.levels, 12)
  f.checked()
})

test('a partial charge releases at 3.6 × (1 + 20% per level) and clears protection before the next attack', () => {
  const f = fixture(hall(), 200)
  f.until(52)
  for (let i = 0; i < 5; i++) f.strike(f.locate(lighthouse))
  const log = f.until(65)
  const full = log.find((e) => e.enemyMove?.id === 803302004)
  assert.equal(full.enemyMove.levels, 7)
  close(full.enemyMove.scale, 8.64)
  assert.equal(full.av, 57.87)
  assert.equal(full.incoming.length, 4)
  for (const h of full.incoming) {
    close(h.damage.raw, full.enemyMove.strength * 8.64)
    assert.equal(h.regeneration.base, 15)
    close(h.effects[0].delay, 25)
  }
  assert.equal(beaconFactor(f.st, f.view()), 1)
  const next = log.find((e) => e.enemyMove?.id === 803302001)
  assert.equal(next.av, full.av)
  assert.equal(next.enemyMove.scale, 2)
  f.checked()
})

test('disrupting all twelve layers stops Skill04, delays only Lighthouse, clears its control and exposes all live enemies for two turns', () => {
  const f = fixture()
  f.until(1)
  const p = f.locate(lighthouse)
  const beacon = f.target(lighthouse)
  const next = beacon.nextAv
  const guard = f.target(guardian)
  const guardAt = guard.nextAv
  f.st.custom[1105].frozen = [1, 1]
  beacon.debuffs.push({ key: 'welt:prison', stat: 'slow', stacks: 1, value: 0 })
  const hits = Array.from({ length: 12 }, () => f.strike(p))
  assert.equal(hits.at(-1).beacon.disrupted, true)
  assert.equal(beacon.levels, 0)
  assert.equal(beacon.attackTurn, 0)
  assert.equal(beaconFactor(f.st, f.view()), 1)
  close(beacon.nextAv, next + 5000 / 172.8)
  close(guard.nextAv, guardAt)
  assert.deepEqual(f.st.custom[1105].frozen, [1, 0])
  assert.ok(!beacon.debuffs.some((b) => b.key === 'welt:prison'))
  for (let i = 0; i < 5; i++) assert.equal(targetAt(f.st, i).beaconFallen, 2)
  const bar = f.st.enemy.toughness
  const strike = f.strike(0, 1, 1, 30)
  assert.equal(f.st.enemy.toughness, bar - 30)
  assert.equal(strike.hits[0].factors.vulnerability, 2)
  const events = f.until(80)
  assert.equal(
    events.some((e) => e.enemyMove?.id === 803302004),
    false,
  )
  assert.equal(guard.beaconFallen, 1)
  assert.equal(beacon.beaconFallen, 2)
  const resumed = f.until(90).filter((e) => e.position === 1 && e.av > 80)
  assert.deepEqual(
    resumed.map((e) => e.enemyMove?.id),
    [803302001, 803302003],
  )
  assert.equal(beacon.beaconFallen, 1)
  assert.equal(beacon.levels, 12)
  f.checked()
})

test('moving to centre preserves the Lighthouse charge and source. Killing it drops both the protection and its Guardians', () => {
  const f = fixture()
  f.until(1)
  f.strike(0, 1, 8000)
  assert.equal(f.locate(lighthouse), 0)
  assert.equal(f.target(lighthouse).levels, 12)
  assert.deepEqual(f.strike(0).beacon, { source: 1, levels: 11 })
  const attack = f.until(20).findLast((e) => e.enemyMove?.id === 803204004)
  assert.deepEqual(attack.beacon, { source: 1, levels: 12 })
  f.checked()

  const other = fixture()
  other.until(1)
  other.strike(1, 1, 8000)
  assert.equal(other.locate(lighthouse), -1)
  assert.equal(other.locate(guardian), -1)
  assert.equal(beaconFactor(other.st, other.view()), 1)
  assert.equal(other.strike(0).hits[0].factors.final, 1)
  other.checked()
})

test('full formation substitutes a blast. The Guardian pair restores two levels despite three animation hits', () => {
  // Use an explicit full first interval to line up two attacks from
  // the other elite with the third Guardian's follow-up.
  const enemy = hall()
  enemy.sides[0].initialAVRatio = 1
  const f = fixture(enemy, 200)
  // Skill04 adds 25 AV at 200 SPD, moving the next hero from 150 to 175.
  const first = f.until(150)
  close(f.st.av, 175)
  const log = first.filter((e) => e.av > 155 && e.position === 1)
  assert.deepEqual(
    log.map((e) => e.enemyMove?.id),
    [803302001, 803302003],
  )
  for (let i = 0; i < 4; i++) f.strike(1)
  const end = f.until(182)
  const pair = end.filter((e) => e.av > 175 && e.position === 8)
  assert.deepEqual(
    pair.map((e) => e.enemyMove.id),
    [803204001, 803204002],
  )
  // The other elite uses two direct attacks at AV 176.77 before the Guardian.
  const feeding = end.filter((e) => e.av > 175 && e.beacon)
  assert.deepEqual(
    feeding.map((e) => [e.enemyMove.id, e.beacon.levels]),
    [
      [405302001, 9],
      [405302002, 10],
      [803204001, 11],
      [803204002, 12],
    ],
  )
  f.checked()
})

test('a broken Guardian loses DoubleStrike and reopens with Skill11 when it recovers', () => {
  const f = fixture({
    name: 'Страж',
    attackId: guardian,
    attacks: 'auto',
    level: 80,
    spd: 100,
    weak: ['Physical'],
    allowBreak: true,
    toughness: 30,
  })
  f.until(110)
  f.strike(0, 1, 1, 30)
  assert.equal(f.st.enemy.broken, true)
  assert.equal(f.st.enemy.attackTurn, 0)
  const log = f.until(350).filter((e) => e.enemyMove)
  assert.deepEqual(
    log.map((e) => [e.av, e.enemyMove.id]),
    [
      [100, 803204004],
      [225, 803204004],
      [325, 803204001],
      [325, 803204002],
    ],
  )
  f.checked()
})
