import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { clearNode, configuration, run } from '../server/model.js'
import { catalog, presets } from '../server/catalog.js'
import { withNode, withWave } from '../shared/hall.js'
import { rankingScore } from '../shared/objective.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { trials, attempt } from '../server/trials.js'

const stage = catalog.stages.find((w) => w.key === '12.2.2')
const max = 15502607
const shared = max * 0.135
function fixture(count = 4, change = {}) {
  const p = withWave(presets[0].profile, stage, 0, false, true)
  const cfg = configuration(p)
  const ids = [1105, 1211, 1106, 1203].slice(0, count)
  return setup(ids, {
    enemy: { ...cfg.enemy, ...change },
    options: { details: true },
    stats: ids.map(() => ({ atk: 2150, spd: 30, critRate: 0, elementDmg: 0 })),
  })
}
function pass(f, av) {
  f.st.units[0].nextAv = av
  advance(f.st, f.ctx)
}
function strike(f, base, scope = 'aoe', position) {
  const m = f.ctx.members[0]
  const h = {
    dmgType: 'basic',
    element: 'Thunder',
    mult: base / 900,
    scaling: 'atk',
    target: scope,
    position,
  }
  return castSkill(f.st, f.ctx, 0, { ...m.skills.basic, hits: [h], toughness: {}, spCost: 0 }, 'A', {
    noSP: true,
    noEnergy: true,
  })
}
const summary = (f) => buildResult(f.st, f.ctx)
const events = (f) => logToArray(f.st.log)
test('The 12.2.2 carrier cannot be hit. Copies only enter after the first activation, track owners and have no natural clock', () => {
  assert.equal(stage.positions[0].foe.copies, true)
  for (const n of [1, 2, 3, 4]) {
    const f = fixture(n)
    assert.equal(f.st.enemy.sides.length, 0)
    assert.equal(f.ctx.enemyCount, 1)
    pass(f, 64)
    const ctx = combatView(f.st, f.ctx)
    assert.equal(ctx.enemyCount, n + 1)
    const owners = ctx.foes.slice(1).map((t) => t.cfg.copyOf)
    assert.deepEqual(
      owners.toSorted(),
      Array.from({ length: n }, (_, i) => i),
    )
    assert.ok(f.st.enemy.sides.every((en) => en.toughness === 240 && en.nextAv > 1e12))
    const e = events(f).find((e) => e.action === 'summon')
    close(e.av, 63.13)
    assert.equal(e.summon.length, n)
    assert.equal(summary(f).reinforcements.goal, 1)
    assert.equal(f.ctx.enemyCount, 1)
    pass(f, 241)
    assert.equal(events(f).filter((e) => e.action === 'enemy' && e.position > 0).length, 0)
  }
  const off = fixture(4, { copies: false })
  pass(off, 100)
  assert.equal(off.st.enemy.sides.length, 0)
})
test('One blast at the body has exactly two neighbours. The owner bonus adds to ordinary vulnerability', () => {
  const f = fixture(4, { extraVuln: 0.3 })
  pass(f, 64)
  const ctx = combatView(f.st, f.ctx)
  const owner = ctx.foes.findIndex((t) => t.cfg.copyOf === 0)
  const g = { ...f, st: cloneState(f.st) }
  close(strike(g, 250000, 'single', owner).damage, 575000)
  close(g.st.enemy.damage, 0)
  assert.equal(g.st.enemy.armor, 7)
  close(strike(f, 250000).damage, 292500 + 575000 + 3 * 325000)
  assert.equal(f.st.enemy.armor, 6)
  close(f.st.enemy.sides[owner - 1].damage, 575000)
  close(summary(f).byTarget[0].hpLeft, 15210107)
  const x = fixture()
  pass(x, 64)
  close(strike(x, 1000, 'adjacent').damage, 2000)
  assert.equal(x.st.enemy.armor, 7)
})
test('Four copy defeats and one on the same AoE across phases match six independent vectors', () => {
  for (const [bar, base, kills, hpLeft] of [
    [1, 1000000, 1, 12509755.055],
    [1, 1500000, 4, 5781199.22],
    [2, 1500000, 1, 12059755.055],
    [2, 1700000, 4, 5601199.22],
  ]) {
    // Isolate the original normal-armor vectors from Skill05 and Glory.
    const f = fixture(4, { scriptAttack: undefined })
    if (bar === 2) strike(f, 20000000, 'single')
    pass(f, bar === 1 ? 64 : 1)
    assert.equal(f.st.enemy.sides.length, 4)
    const e = strike(f, base)
    close(e.damage, base * 5.9)
    const r = summary(f)
    close(f.st.enemy.selfLoss, kills * shared)
    close(r.byTarget[0].hpLeft, hpLeft, 0.051)
    assert.equal(r.reinforcements.defeats, 0)
    assert.equal(r.reinforcements.copyKills, kills)
    close(rankingScore(r), bar * max - hpLeft, 0.051)
    close(r.reinforcements.effective + r.reinforcements.overkill, r.total, 0.11)
    assert.equal(f.st.enemy.armor, 6)
    assert.equal(f.st.enemy.sides.length, 4 - kills)
    if (bar === 2 && kills === 1)
      assert.deepEqual(
        r.byTarget.filter((x) => x.copy && x.hpLeft).map((x) => x.hpLeft),
        [127774, 127774, 127774],
      )
  }
  const f = fixture()
  pass(f, 64)
  close(strike(f, 1000000, 'single').damage, 900000)
  close(summary(f).byTarget[0].hpLeft, 14602607)
})
test('On bar two, a 1.5M AoE under Glory kills all four copies. Titan armor only reduces damage against the body', () => {
  const f = fixture()
  strike(f, 20000000, 'single')
  pass(f, 1)
  const row = strike(f, 1500000)
  const r = summary(f)
  close(row.damage, 1500000 * 1.3 * (0.7 + 2 + 3))
  assert.equal(row.glory, 1)
  assert.equal(r.reinforcements.copyKills, 4)
  close(r.byTarget[0].hpLeft, 5766199.22)
  assert.equal(f.st.enemy.armor, 11)
  assert.equal(f.st.enemy.sides.length, 0)
  close(rankingScore(r), 2 * max - 5766199.22)
})

test('Natural and forced removal are distinct. An incidental phase crossing never damages phase two', () => {
  const f = fixture()
  pass(f, 64)
  strike(f, 14900000, 'single')
  strike(f, 1900000, 'single', 1)
  assert.equal(f.st.enemy.phase, 2)
  assert.equal(f.st.enemy.sides.length, 0)
  close(f.st.enemy.selfLoss, 0)
  close(summary(f).byTarget[0].hpLeft, max)
  assert.equal(summary(f).reinforcements.copyKills, 1)
  pass(f, 65)
  assert.equal(f.st.enemy.sides.length, 4)
  strike(f, 20000000, 'single')
  const r = summary(f)
  assert.equal(r.reinforcements.copyKills, 1)
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.reachedAt, 65)
  close(rankingScore(r), max * 2)
  assert.equal(events(f).filter((e) => e.action === 'phase').length, 1)
})
test('Summon clearance preserves positions, separate progress and reproducible two-wave reports', () => {
  const p = withNode(presets[5].profile, catalog.stages, '12.2')
  p.enemy.maxHp = 1
  for (const f of p.enemy.sides) f.maxHp = 1
  p.options.beamWidth = 3
  p.battle.cycles = 4
  const r = run(p)
  inspectReport(r, p)
  const brief = clearNode(p)
  assert.ok(r.timeline.some((e) => e.summon?.length === 4 && e.wave === 2))
  assert.equal(r.byTarget.filter((t) => t.copy).length, 4)
  assert.ok(r.reinforcements.copyDamage > 0)
  assert.equal(brief.total, r.total)
  close(brief.progress, rankingScore(r) / brief.hp)
  const args = { profile: p, seed: 801 }
  const s = trials({ ...args, iterations: 3 })
  for (let index = 0; index < 3; index++) {
    const replay = attempt({ ...args, index })
    inspectReport(replay, p)
    assert.equal(s.totals[index], replay.total)
    assert.equal(s.reinforcements.removedHP[index], rankingScore(replay))
  }
})

test('Copies occupy only the owner. Raising or clearing a cap never counts as healing', () => {
  // Isolate the HP cap from the body's two damaging actions before the summon.
  const f = fixture(2, { scriptAttack: undefined })
  const a = f.st.custom['1105']
  const b = f.st.custom['1211']
  pass(f, 64)
  assert.equal(a.hpRatio, 0.5)
  assert.equal(b.hpRatio, 0.5)
  const position = combatView(f.st, f.ctx).foes.findIndex((t) => t.cfg.copyOf === 0)
  const tick = () => f.cast('ult')
  tick()
  close(summary(f).byMember[0].restored, 0)
  strike(f, 1356478 / 4, 'single', position)
  close(a.hpLimit, 0.75)
  close(a.hpRatio, 0.5)
  close(b.hpLimit, 0.5)
  tick()
  close(a.hpRatio, 0.75)
  close(b.hpRatio, 0.5)
  const restored = summary(f).byMember[0].restored
  close(restored, f.stats(0).hp * 0.25)
  strike(f, 1e6, 'single', position)
  assert.equal(a.hpLimit, undefined)
  close(a.hpRatio, 0.75)
  strike(f, 2e7, 'single')
  assert.equal(b.hpLimit, undefined)
  close(b.hpRatio, 0.5)
  close(summary(f).byMember[0].restored, restored)
  tick()
  close(a.hpRatio, 1)
  assert.ok(b.hpRatio > 0.5)
})
test('A copy is not a hit on Blade, no charge nor loss tally, his own follow-up respects the limit', () => {
  const p = withWave(presets[0].profile, stage, 0, false, true)
  const f = setup([1205], {
    enemy: { ...configuration(p).enemy, scriptAttack: undefined },
    stats: [{ spd: 30 }],
    gear: [{ eidolon: 4 }],
  })
  pass(f, 64)
  const c = f.st.custom['1205']
  assert.equal(c.hpRatio, 0.5)
  assert.equal(c.charge, 0)
  assert.equal(c.tally, 0)
  c.hpRatio = 0.48
  const skill = f.ctx.members[0].skills.talent
  castSkill(f.st, f.ctx, 0, { ...skill, hits: [], slot: 'fua' }, 'F', { noSP: true, noEnergy: true })
  close(c.hpRatio, 0.5)
  close(c.tally, f.stats().hp * 0.02 * 0.25)
})

test('On bar two Fear follows the individual living copy. Damage rises, the original coefficient and energy do not', () => {
  const f = fixture()
  const advanceTo = (t) => {
    f.st.pending = null
    pass(f, t)
  }
  advanceTo(64)
  assert.ok(!events(f).find((e) => e.summon).fear)
  assert.ok(f.ctx.members.every((m) => !f.st.custom[m.charId].hearseSign))
  strike(f, 20000000, 'single')
  advanceTo(65)
  const summons = events(f).filter((e) => e.summon)
  assert.equal(summons[1].fear, true)
  const other = cloneState(f.st)
  const ctx = combatView(f.st, f.ctx)
  const owner = ctx.foes[1].cfg.copyOf
  strike(f, 1900000, 'single', 1)
  for (const m of f.ctx.members) {
    assert.equal(!!f.st.custom[m.charId].hearseSign, m.idx !== owner)
    assert.ok(other.custom[m.charId].hearseSign)
    f.st.units[m.idx].energy = 0
  }
  advanceTo(145)
  const hit = events(f).find((e) => e.nikador === 6)
  for (const [i, m] of f.ctx.members.entries()) {
    const packet = hit.incoming.find((h) => h.charId === m.charId)
    const d = packet.damage
    close(d.raw, (625.5117 * 14 * 1.2) / 4)
    assert.equal(!!d.fear, i !== owner)
    close(d.mitigation, i === owner ? 1 : 1.1)
    close(d.taken, d.raw * d.defense * d.mitigation)
    close(packet.energyAfter - packet.energyBefore, 16.5)
  }
  strike(f, 21000000)
  assert.ok(f.ctx.members.every((m) => !f.st.custom[m.charId].hearseSign))
})
test('No Fear marks in the isolated copy simulation or with manual incoming attacks', () => {
  for (const change of [
    { scriptAttack: undefined },
    { incoming: { target: 'all', rawDamage: 50, energy: 1 } },
  ]) {
    const f = fixture(4, change)
    strike(f, 20000000, 'single')
    pass(f, 1)
    assert.equal(f.st.enemy.sides.length, 4)
    assert.ok(!events(f).find((e) => e.summon).fear)
    assert.ok(f.ctx.members.every((m) => !f.st.custom[m.charId].hearseSign))
  }
})
