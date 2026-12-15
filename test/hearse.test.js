import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration, run, clearNode } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { withWave, withNode } from '../shared/hall.js'
import { advance, buildResult, castSkill, logToArray, cloneState } from '../vendor/engine2/sim.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { combatView } from '../vendor/engine2/elimination.js'
import { carrierTurn } from '../vendor/engine2/hearse.js'

const stage = catalog.stages.find((s) => s.key === '12.2.2')
const wave = withWave(presets[0].profile, stage, 0, false, true)
const { enemy } = configuration(wave)
function encounter({ ids = [1105, 1211, 1106, 1203], stat, changes } = {}) {
  const f = setup(ids, {
    enemy: { ...enemy, ...changes },
    options: { details: true },
    cycles: 6,
    stats: ids.map((_, i) => ({ hp: 4000, def: 1150, atk: 2150, spd: 12, energyRegen: 0, ...stat?.(i) })),
  })
  const { st, ctx } = f
  const log = () => logToArray(st.log)
  const advanceTo = (av) => {
    st.pending = null
    st.units[0].nextAv = av
    advance(st, ctx)
    return log()
  }
  const attack = (position = 0, base = 2100000) =>
    castSkill(
      st,
      ctx,
      0,
      {
        ...ctx.members[0].skills.basic,
        hits: [
          {
            target: 'single',
            position,
            dmgType: 'basic',
            mult: base / 900,
            element: 'Thunder',
            scaling: 'atk',
          },
        ],
        toughness: {},
        spCost: 0,
      },
      'A',
      { noEnergy: true, noSP: true },
    )
  const barTwo = () => {
    attack(0, 20000000)
    advanceTo(1)
  }
  return { ...f, advanceTo, attack, log, barTwo, summary: () => buildResult(st, ctx, []) }
}
test('The third pair on bar one replaces the survivors. HP and credits belong to the right generation', () => {
  // Slot 1 supplies a fixed clock for this check of replacement timing.
  const f = encounter({ stat: (i) => (i === 0 ? { effectRes: 1 } : {}) })
  f.advanceTo(66)
  f.attack(1, 1000)
  f.attack(2)
  const old = f.summary()
  const independent = cloneState(f.st)
  f.st.enemy.sides[0].debuffs.push({ key: 'old', stat: 'slow', value: 0.1, stacks: 1 })
  f.st.enemy.dots.push({ key: 'old', position: 1, remaining: 2, hit: { position: 1 } })
  const charges = f.advanceTo(210).filter((e) => e.summon)
  assert.equal(charges.length, 2)
  assert.equal(charges[0].summon.length, 4)
  assert.deepEqual(charges[1].replaced, [1, 3, 4])
  assert.ok(charges[1].av > 205 && charges[1].av < 206)
  const current = f.summary()
  assert.equal(current.reinforcements.copyKills, 1)
  assert.equal(current.reinforcements.copyDamage, old.reinforcements.copyDamage)
  assert.equal(current.byTarget[0].selfLoss, old.byTarget[0].selfLoss)
  for (const [i, t] of current.byTarget.slice(1).entries()) {
    assert.equal(t.copy.spawnHP, 1356478 * 2)
    assert.equal(t.hpLeft, 1356478)
    assert.equal(t.copy.dismissedHP, old.byTarget[i + 1].hpLeft)
  }
  assert.equal(f.st.enemy.sides.length, 4)
  assert.ok(f.st.enemy.sides.every((x) => x.debuffs.length === 0))
  assert.equal(f.st.enemy.dots.length, 0)
  assert.equal(independent.enemy.sides.length, 3)
  assert.ok(!charges.some((e) => e.fear))
})
test('Four absorbed marks on bar two deal 120% of each personal maximum before Fear. No kill credit or HP transfer.', () => {
  const f = encounter({ stat: (i) => ({ hp: 4000 + 500 * i, def: 800 * i, effectRes: 1 }) })
  f.barTwo()
  f.advanceTo(90)
  const prior = f.summary()
  const hit = f.advanceTo(145).find((e) => e.hearse)
  assert.ok(hit)
  assert.deepEqual(hit.hearse.absorbed, [1, 2, 3, 4])
  close(hit.hearse.ratio, 1.2)
  assert.equal(hit.incoming.length, 4)
  for (const [i, { damage: d }] of hit.incoming.entries()) {
    close(d.raw, (4000 + 500 * i) * 1.2)
    assert.equal(d.defense, 1)
    close(d.taken, d.raw * 1.1)
    assert.equal(d.fear, true)
    assert.equal(d.lethal, true)
  }
  assert.equal(f.st.enemy.sides.length, 0)
  assert.equal(f.summary().reinforcements.copyKills, 0)
  assert.equal(f.summary().byTarget[0].selfLoss, prior.byTarget[0].selfLoss)
  for (const u of Object.values(f.st.custom)) {
    assert.equal(u.hearseSign, undefined)
    assert.equal(u.hpLimit, undefined)
  }
  const summons = f.advanceTo(208).filter((e) => e.summon)
  assert.equal(summons.length, 2)
  assert.ok(summons.every((e) => e.fear))
  assert.ok(
    f
      .summary()
      .byTarget.slice(1)
      .every((t) => t.copy.spawnHP === 2 * 1627774),
  )
})
test('Skill03 scales by survivors, not by party size. A marked and a freed hero take different damage', () => {
  for (let n = 0; n < 4; n++) {
    // Keep the measurement clock independent of Hearse's Imprisonment.
    const f = encounter({ stat: () => ({ effectRes: 1 }) })
    f.barTwo()
    for (let i = n; i < 4; i++) f.attack(1)
    const living = new Set(
      f
        .summary()
        .byTarget.filter((t) => t.copy && t.hpLeft)
        .map((t) => t.copy.owner),
    )
    assert.equal(living.size, n)
    const e = f.advanceTo(146).find((e) => e.hearse)
    assert.equal(e.hearse.absorbed.length, n)
    const base = [1200, 1800, 2400, 3000][n]
    assert.equal(e.incoming.length, 4)
    for (const h of e.incoming) {
      close(h.damage.raw, base)
      close(h.damage.taken, base * (living.has(h.charId) ? 1.1 : 1))
      assert.equal(!!h.damage.fear, living.has(h.charId))
    }
    assert.equal(f.summary().reinforcements.copyKills, 4 - n)
    assert.equal(f.st.enemy.sides.length, 0)
  }
})
test('One hero is still one copy and gets the normal energy refund. A shield absorbs the hit before HP', () => {
  const f = encounter({ ids: [1105], stat: () => ({ effectRes: 1 }) })
  f.barTwo()
  f.advanceTo(100)
  f.st.units[0].buffs.push({ stat: 'shield', value: 50000, key: 'test', stacks: 1 })
  f.st.units[0].energy = 0
  const hit = f.advanceTo(146).find((e) => e.hearse)
  const [h] = hit.incoming
  close(h.damage.raw, 1800)
  close(h.damage.absorbed, 1980)
  close(h.damage.taken, 0)
  close(h.energyAfter - h.energyBefore, 20)
})
test('The simple copy mode has only one set per bar and no automatic damage', () => {
  for (const changes of [
    { scriptAttack: undefined },
    { incoming: { target: 'all', rawDamage: 50, energy: 1 } },
  ]) {
    const f = encounter({ changes })
    f.barTwo()
    const log = f.advanceTo(440)
    assert.equal(log.filter((e) => e.summon).length, 1)
    assert.ok(!log.some((e) => e.hearse || e.fear))
  }
})
test('A long second wave keeps a reproducible damage ledger even with two or more waves of copies', () => {
  const p = withNode(presets[0].profile, catalog.stages, '12.2')
  p.battle.cycles = 6
  p.options.beamWidth = 1
  p.enemy.maxHp = 1
  for (const foe of p.enemy.sides) foe.maxHp = 1
  p.enemy.nextWave.foes[0].maxHp = 99999999
  const r = run(p)
  inspectReport(r, p)
  assert.equal(clearNode(p).total, r.total)
  assert.ok(r.timeline.filter((e) => e.summon).length >= 2)
  const q = { profile: p, seed: 783 }
  const s = trials({ ...q, iterations: 3 })
  for (let i = 0; i < 3; i++) {
    const t = attempt({ ...q, index: i })
    inspectReport(t, p)
    assert.equal(t.total, s.totals[i])
    assert.equal(t.reinforcements.effective, s.reinforcements.effective[i])
  }
})

test('The strike redirects raw packets once. Clara counters the whole strike, not each of its four hits', () => {
  const f = encounter({ ids: [1107, 1208], stat: () => ({ effectRes: 1 }) })
  f.barTwo()
  f.advanceTo(90)
  f.st.units[1].buffs.push({ key: 'fu:hp', stat: 'hpPct', value: 0, stacks: 1 })
  const log = f.advanceTo(146)
  const i = log.findIndex((e) => e.hearse)
  assert.ok(i > 0)
  const [{ damage: clara }, { damage: fu }] = log[i].incoming
  close(clara.diverted, 4000 * 0.6 * 0.65)
  close(fu.transferred, clara.diverted)
  close(clara.raw + fu.raw, 2 * 4000 * 0.6)
  const counters = log.slice(i + 1).filter((e) => e.charId === '1107' && e.action === 'F')
  assert.equal(counters.length, 1)
  assert.equal(counters[0].av, log[i].av)
  assert.ok(!f.st.custom['1107'].hearseSign)
})
test('Absorption restores a newly broken body and removes control even if the last copy was already killed', () => {
  const f = encounter({ ids: [1105], stat: () => ({ effectRes: 1 }) })
  f.barTwo()
  f.attack(1)
  f.advanceTo(90)
  const { enemy: boss, shared } = f.st
  assert.equal(boss.sides.length, 0)
  boss.broken = true
  boss.toughness = 0
  boss.debuffs.push(
    { key: 'welt:prison' },
    { key: 'break:prison' },
    { key: 'active' },
    { key: 'break:exposed', untilRecovery: true },
  )
  shared.breakControl = { owner: 0, hit: { element: 'Ice' } }
  f.st.custom['1105'].frozen = [1]
  f.st.custom['1105'].freeze = true
  const ctx = combatView(f.st, f.ctx)
  const turn = carrierTurn(f.st, ctx)
  assert.equal(turn.hearse.absorbed.length, 0)
  assert.equal(boss.broken, false)
  assert.equal(boss.toughness, ctx.foes[0].total)
  assert.ok(!shared.breakControl && !f.st.custom['1105'].freeze && !f.st.custom['1105'].frozen[0])
  assert.deepEqual(
    boss.debuffs.map((d) => d.key),
    ['active'],
  )
})
test('A real preset preserves the carrier action in the timeline and in seeded attempts', () => {
  const p = withWave(presets[23].profile, stage, 0, false, true)
  p.battle.cycles = 6
  p.options.beamWidth = 1
  const r = run(p)
  inspectReport(r, p)
  const hit = r.timeline.find((e) => e.hearse)
  assert.equal(hit.hearse.absorbed.length, 3)
  assert.equal(hit.incoming.filter((h) => h.damage.fear).length, 3)
  const args = { profile: p, seed: 317 }
  const s = trials({ ...args, iterations: 8 })
  let absorbed = 0
  for (let index = 0; index < 8; index++) {
    const a = attempt({ ...args, index })
    assert.equal(a.total, s.totals[index])
    inspectReport(a, p)
    absorbed += a.timeline.filter((e) => e.hearse).length
  }
  assert.ok(absorbed > 0)
})
