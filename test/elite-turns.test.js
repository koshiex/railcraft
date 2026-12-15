import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { chooseTargets } from '../vendor/engine2/aggro.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'

const party = [1102, 1105, 1209, 1306]
function fight(attackId, cycles = 2, ids = party, o = {}) {
  const f = setup(ids, {
    cycles,
    enemy: { attackId, attacks: 'auto', spd: 100, level: 80, weak: [], res: {}, ...o.enemy },
    stats: ids.map(() => ({ hp: 30000, def: 2000, spd: 10, effectRes: 1, energyRegen: 0, ...o.stats })),
  })
  function play() {
    advance(f.st, f.ctx)
    const all = logToArray(f.st.log)
    const moves = all.filter((e) => e.enemyMove)
    const hits = all.filter((e) => e.incoming)
    return { all, moves, hits }
  }
  return { ...f, play }
}
test('the Ascended gives 10 to the focus and 5 to each neighbour with equal damage, bounces award 5 per hit', () => {
  const f = fight(2023030)
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 1, order: 1 })
  const { hits, moves } = f.play()
  assert.deepEqual(
    moves.map((e) => e.enemyMove.id),
    [202303003, 202303002, 202303001, 202303004],
  )
  const [, blast, volley] = hits
  assert.deepEqual(
    blast.incoming.map((e) => [e.charId, e.regeneration.base]),
    [
      ['1105', 10],
      ['1102', 5],
      ['1209', 5],
    ],
  )
  for (const x of blast.incoming) close(x.damage.raw, 552.320784 * 2)
  // Monster_XP_Elite02_02_Ability:268–421. FirstHit, three repeated
  // templates, then a final independent retarget with SPHitRatio=1.
  assert.equal(volley.targeting.path.length, 5)
  assert.equal(volley.targeting.path[0], '1105')
  assert.equal(
    volley.incoming.reduce((n, r) => n + r.regeneration.base, 0),
    25,
  )
  for (const r of volley.incoming) close(r.damage.raw, (552.320784 * r.regeneration.base) / 5)
  assert.equal(hits.length, 3)
  assert.equal(moves.at(-1).enemyMove.energy, 0)
})
test('a single-unit team takes all five bounces and seeded repetitions can legally hit the same slot twice', () => {
  const solo = fight(2023030, 2, [1102], { stats: { effectRes: 0 } })
  const v = solo.play().hits.at(-1)
  assert.equal(v.incoming[0].regeneration.base, 25)
  const shear = v.incoming[0].effects[0]
  assert.equal(shear.kind, 'wind')
  assert.equal(shear.attempts, 5)
  assert.equal(shear.landed, 5)
  assert.equal(shear.stacks, 5)
  close(v.incoming[0].damage.raw, 552.320784 * 5)
  const f = fight(2023030)
  f.st.rng = randomState(8724, 1)
  const paths = Array.from(
    { length: 24 },
    () => chooseTargets(f.st, f.ctx, { bounces: 5, repeat: true }).targeting.path,
  )
  assert.ok(paths.some((path) => path.some((id, j) => j && id === path[j - 1])))
})
test('a sweep starts at the specified edge and neither aggro nor the end of a small party adds phantom neighbours', () => {
  for (const count of [1, 2, 3, 4]) {
    const f = fight(4013010, 1, party.slice(0, count))
    f.st.enemy.debuffs.push({ stat: 'taunt', src: count - 1 })
    const left = chooseTargets(f.st, f.ctx, { target: 'blast', sweep: 'left' })
    const right = chooseTargets(f.st, f.ctx, { target: 'blast', sweep: 'right' })
    const list = f.st.units.map((_, i) => i)
    assert.deepEqual(left.targets, list.slice(0, 3))
    assert.deepEqual(right.targets, list.toReversed().slice(0, 3))
    assert.equal(left.targeting, undefined)
    f.st.shared.territory = count - 1
    assert.deepEqual(chooseTargets(f.st, f.ctx, { target: 'blast', sweep: 'left' }).targets, [count - 1])
  }
})
test('Direwolf locks, pays the 125% delay and grants 20 once. A shield at the start prevents Dismantle', () => {
  const f = fight(1013020)
  const { hits, moves } = f.play()
  assert.deepEqual(
    moves.map((e) => [e.enemyMove.id, e.av]),
    [
      [101302003, 100],
      [101302002, 100],
      [101302001, 225],
      [101302004, 225],
    ],
  )
  assert.equal(hits[1].targeting.focus, moves[1].enemyMove.aim)
  close(hits[1].incoming[0].damage.raw, 552.320784 * 4)
  assert.equal(hits[1].incoming[0].regeneration.base, 20)
  assert.notEqual(hits[1].targeting.focus, hits[2].targeting.focus)
  const protectedTeam = fight(1013020)
  for (const u of protectedTeam.st.units) u.buffs.push({ key: 'test', stat: 'shield', value: 1e4, stacks: 1 })
  assert.equal(protectedTeam.play().hits.length, 2)
})
test('one unshielded hero remains a valid Dismantle target. A shield broken by Felling Order still blocks it', () => {
  const solo = fight(1013020, 2, [1102])
  const hits = solo.play().hits
  assert.deepEqual(
    hits.map((e) => e.incoming[0].regeneration.base),
    [10, 20, 10],
  )
  assert.equal(hits[2].targeting.focus, '1102')
  assert.equal(hits[2].enemyMove.id, 101302004)
  const protectedSolo = fight(1013020, 2, [1102])
  protectedSolo.st.enemy.attackTurn = 1
  protectedSolo.st.enemy.aim = 0
  protectedSolo.st.units[0].buffs.push({ key: 'test', stat: 'shield', value: 1, stacks: 1 })
  const other = protectedSolo.play().hits
  assert.equal(other[0].enemyMove.id, 101302001)
  assert.ok(other[0].incoming[0].damage.raw > 1)
  assert.ok(!other.some((e) => e.enemyMove.id === 101302004))
})
test('10.2.1 Dismantle selects the highest remaining HP ratio after both elites have acted', () => {
  const stage = catalog.stages.find((s) => s.key === '10.2.1')
  const enemy = configuration(withWave(presets[0].profile, stage, 0, false, true)).enemy
  const ids = [1105, 1211, 1106, 1402]
  const f = setup(ids, {
    enemy,
    stats: ids.map(() => ({ hp: 40000, def: 1150, spd: 10, effectRes: 0, energyRegen: 0 })),
    options: { details: true },
  })
  for (const id of ids) f.st.custom[id].hpRatio = id === 1106 ? 1 : 0.55
  for (const unit of f.st.units) unit.nextAv = 130
  advance(f.st, f.ctx)
  const log = logToArray(f.st.log)
  assert.ok(log.some((e) => e.enemyMove?.attackId === 1023010))
  const saw = log.find((e) => e.enemyMove?.id === 101302001)
  const next = log.find((e) => e.enemyMove?.id === 101302004)
  assert.equal(saw.targeting.focus, '1211')
  close(next.timestamp, (2.25 * 10000) / 190.08)
  assert.equal(next.targeting.reason, 'hpRatio')
  assert.deepEqual(
    next.targeting.odds.map((t) => t.chance),
    [0, 0, 1, 0],
  )
  assert.equal(next.incoming[0].charId, '1106')
  assert.equal(next.incoming[0].regeneration.base, 10)
  close(next.incoming[0].damage.raw, 610.105752 * 2.5)
})
test('two candidates can include the initial victim if their HP ratio remains higher after the saw', () => {
  const f = fight(1013020, 1, [1102, 1104])
  f.st.enemy.attackTurn = 1
  f.st.enemy.aim = 0
  f.st.custom['1104'].hpRatio = 0.4
  const hits = f.play().hits
  assert.deepEqual(
    hits.map((e) => e.targeting.focus),
    ['1102', '1102'],
  )
  assert.deepEqual(
    hits[1].targeting.odds.map((t) => t.chance),
    [1, 0],
  )
})
test('Dismantle breaks ties uniformly between full-health candidates regardless of Path or aggro', () => {
  const f = fight(1013020, 1, [1102, 1104, 1211])
  const hit = { target: 'aggro', highest: 'hpRatio' }
  f.st.custom['1211'].hpRatio = 0.99
  const choices = new Set()
  for (let i = 0; i < 24; i++) {
    f.st.rng = randomState(412, i)
    const { targeting } = chooseTargets(f.st, f.ctx, hit)
    assert.deepEqual(
      targeting.odds.map((t) => t.chance),
      [0.5, 0.5, 0],
    )
    choices.add(targeting.focus)
  }
  assert.deepEqual([...choices].sort(), ['1102', '1104'])
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 2 })
  assert.equal(chooseTargets(f.st, f.ctx, hit).targeting.focus, '1211')
  f.st.shared.territory = 1
  assert.equal(chooseTargets(f.st, f.ctx, hit).targeting.reason, 'territory')
})
test('Mighty Primate retains its mark across three attacks, switching targets when a character uses their skill', () => {
  const f = fight(2023020, 4, party, { stats: { spd: 8 } })
  const { hits, moves } = f.play()
  const aim = moves[0].enemyMove.aim
  assert.deepEqual(
    hits.map((e) => e.targeting.focus),
    [aim, aim, aim],
  )
  assert.ok(hits.every((e) => e.targeting.reason === 'locked' && e.incoming[0].regeneration.base === 15))
  assert.ok(hits[1].incoming[0].damage.raw > hits[0].incoming[0].damage.raw)
  const b = fight(2023020)
  b.st.units[2].nextAv = 130
  b.play()
  assert.notEqual(b.st.enemy.aim, 2)
  b.act('E')
  assert.equal(b.st.enemy.aim, 2)
  assert.equal(b.play().hits.at(-1).targeting.focus, '1209')
})
test('Searing Prowler’s non-attack preparation increases speed and ATK and does not feed energy', () => {
  const f = fight(1023010, 4)
  const { moves, hits } = f.play()
  assert.deepEqual(
    moves.slice(0, 4).map((e) => [e.av, e.enemyMove.id]),
    [
      [100, 102301001],
      [200, 102301002],
      [300, 102301004],
      [350, 102301005],
    ],
  )
  assert.equal(moves[2].incoming, undefined)
  assert.equal(hits[2].incoming.length, 4)
  close(hits[2].incoming[0].damage.raw, 552.320784 * 1.2 * 3)
})
