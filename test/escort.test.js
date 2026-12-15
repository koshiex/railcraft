import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { targetAt } from '../vendor/engine2/targets.js'
import { escortLeaving, escortSpawn, escortStep } from '../vendor/engine2/escort.js'
import { randomState } from '../vendor/engine2/random.js'

// Challenge 1037, HardLevelGroup 3. The timings below are measured from
// entry into the first wave and include no speed changes or interruptions.
function opponent(key) {
  const stage = catalog.stages.find((s) => s.key === key)
  return configuration(withWave(presets[0].profile, stage, 0, false, true)).enemy
}
function encounter(key, changes = {}) {
  const ids = [1105, 1211, 1106, 1402]
  const { st, ctx } = setup(ids, {
    enemy: { ...opponent(key), ...changes },
    stats: ids.map(() => ({ spd: 10, hp: 40000, def: 1150, energyRegen: 0, effectRes: 0 })),
    options: { details: true },
  })
  function until(av, state = st) {
    state.pending = null
    for (const u of state.units) u.nextAv = av
    advance(state, ctx)
    return logToArray(state.log)
  }
  function strike(position, mult = 1, count = 1) {
    const hit = { dmgType: 'basic', element: 'Quantum', scaling: 'atk', mult, position, target: 'single' }
    const basic = { ...ctx.members[0].skills.basic, hits: Array(count).fill(hit), toughness: {}, spCost: 0 }
    castSkill(st, ctx, 0, basic, 'A', { noSP: true, noEnergy: true })
  }
  const view = () => combatView(st, ctx)
  const find = (id) => view().foes.findIndex((f) => f.cfg.attackId === id)
  return { st, ctx, until, strike, find, view }
}

test('12.1.1 summons two Dark Sun Archers on Skill02 and neither gets an ordinary turn', () => {
  const f = encounter('12.1.1')
  const log = f.until(105)
  const add = log.find((e) => e.arrivals)
  assert.equal(add?.av, 52.61)
  assert.deepEqual(
    add.arrivals.map((a) => a.position),
    [2, 3],
  )
  // HP = 279 × 375.4385 × 7.1 × 70%. ATK = 18 × 34.75065 × 80%.
  assert.deepEqual(
    add.arrivals.map((a) => a.hp),
    [520594, 520594],
  )
  const p = f.find(403205002)
  const { cfg } = f.view().foes[p]
  close(cfg.scriptAttack, 500.40936)
  close(cfg.spd, 204.6)
  assert.equal(cfg.toughness, 90)
  assert.equal(cfg.escortOf, 1)
  assert.ok(targetAt(f.st, p).nextAv > 1e12)
  assert.ok(!log.some((e) => e.enemyMove?.id === 403205001))
})

const shots = (log) => log.filter((e) => e.enemyMove?.id === 403205001)

test('only attacks BY the owning Gryphon trigger every surviving Archer, once per attack', () => {
  const f = encounter('12.1.1')
  f.until(60)
  f.strike(0)
  f.strike(f.find(4033030), 1, 3)
  assert.equal(shots(f.until(100)).length, 0)
  const branch = cloneState(f.st)
  const log = f.until(150)
  const actions = shots(log)
  assert.deepEqual(shots(f.until(150, branch)), actions)
  assert.deepEqual(
    actions.map((e) => [e.av, e.position]),
    [
      [105.22, 2],
      [105.22, 3],
      [148.26, 2],
      [148.26, 3],
    ],
  )
  for (const e of actions) {
    assert.ok(e.enemyMove.reaction)
    assert.equal(e.incoming.length, 4)
    for (const r of e.incoming) {
      assert.equal(r.regeneration.base, 10)
      close(r.damage.raw, 500.40936 * 2.5)
    }
  }
  assert.deepEqual(
    log.filter((e) => e.av === 105.22).map((e) => e.enemyMove?.id),
    [403303001, 403205001, 403205001, 403303003],
  )
})

test('an Archer filters break and control on the next Gryphon attack before firing again', () => {
  const f = encounter('12.1.1')
  f.until(60)
  const archer = targetAt(f.st, f.find(403205002))
  archer.broken = true
  archer.toughness = 0
  f.strike(f.find(4033030))
  assert.equal(shots(f.until(61)).length, 0)
  assert.equal(archer.broken, true)
  assert.deepEqual(
    shots(f.until(106)).map((e) => e.position),
    [3],
  )
  assert.equal(archer.broken, false)
  assert.equal(archer.toughness, 90)
  archer.debuffs.push({ key: 'welt:prison', stat: 'slow', value: 0.1, stacks: 1 })
  assert.deepEqual(
    shots(f.until(151)).map((e) => e.position),
    [3, 3],
  )
  assert.equal(
    archer.debuffs.some((d) => d.key === 'welt:prison'),
    false,
  )
  assert.deepEqual(
    shots(f.until(205)).map((e) => e.position),
    [3, 3, 2, 3],
  )
})

test('the second call fills one vacancy with two elites, two when the other elite has fallen', () => {
  for (const alone of [false, true]) {
    const f = encounter('12.1.1')
    f.until(60)
    if (alone) f.strike(f.find(5013010), 50000)
    const result = f.until(220)
    const groups = result.filter((e) => e.arrivals?.length).map((e) => e.arrivals.length)
    assert.deepEqual(groups, [2, alone ? 2 : 1])
    assert.equal(f.view().enemyCount, 5)
    assert.equal(new Set(f.st.field.slots).size, 5)
    assert.equal(f.view().foes.filter(({ cfg }) => cfg.attackId === 403205002).length, alone ? 4 : 3)
    // Two old archers respond before the new summons appear.
    assert.equal(shots(result).length, 6)
  }
})

test('12.1.1 Archer death takes 12% of owner max HP, while dismissal pays nobody', () => {
  for (const killOwner of [false, true]) {
    const f = encounter('12.1.1')
    f.until(60)
    f.strike(f.find(killOwner ? 4033030 : 403205002), 50000)
    const events = f.until(65)
    const report = buildResult(f.st, f.ctx)
    const owner = report.byTarget[1]
    const add = report.byTarget.find((t) => t.minion?.spawnHP)
    const defeats = events.filter((e) => e.defeat)
    assert.equal(defeats.length, 1)
    if (killOwner) {
      assert.equal(f.find(403205002), -1)
      assert.equal(add.minion.dismissedHP, 520594)
      assert.equal(f.find(4033030), -1)
      assert.equal(defeats[0].defeat.archerLoss, undefined)
    } else {
      assert.equal(f.view().foes.filter(({ cfg }) => cfg.attackId === 403205002).length, 1)
      close(owner.selfLoss, 3718531 * 0.12)
      assert.equal(defeats[0].defeat.archerLoss.owner, 1)
      close(defeats[0].defeat.archerLoss.amount, 3718531 * 0.12)
      assert.equal(report.reinforcements.minionKills, 1)
    }
  }
})

test('Archer death clips the transfer to the remaining HP and gives no duplicate kill energy', () => {
  const f = encounter('12.1.1')
  f.until(60)
  const body = f.find(4033030)
  targetAt(f.st, body).selfLoss = f.view().foes[body].cfg.maxHp - 1000
  f.strike(f.find(403205002), 50000)
  const defeats = f.until(61).filter((e) => e.defeat)
  assert.equal(defeats.length, 2)
  const direct = defeats.find((e) => e.defeat.minion)
  const transfer = defeats.find((e) => !e.defeat.minion)
  assert.deepEqual(direct.defeat.archerLoss, { owner: 1, amount: 1000 })
  assert.equal(direct.defeat.energy, 10)
  assert.equal(transfer.defeat.code, 'archer')
  assert.equal(transfer.defeat.energy, 0)
  assert.equal(transfer.charId, null)
})

test('two Gryphons do not share their summons, even after a refocus', () => {
  const f = encounter('12.1.1', { ...opponent('12.1.1').sides[0], initialAVRatio: 1 })
  const arrivals = f.until(60).filter((e) => e.arrivals)
  assert.equal(arrivals.length, 2)
  const slots = f.view().foes.flatMap(({ cfg }, p) => (cfg.escortOf === 1 ? [f.st.field.slots[p]] : []))
  assert.ok(slots.length >= 1)
  f.strike(1)
  assert.equal(shots(f.until(61)).length, 0)
  f.strike(0, 50000)
  f.until(62)
  assert.deepEqual(f.st.field.slots, [1, ...slots])
  assert.deepEqual(
    shots(f.until(106)).map((e) => e.position),
    slots,
  )
})

test('12.2.1 warriors arrive on either side of their owner and follow independent clocks until absorbed', () => {
  const f = encounter('12.2.1')
  const log = f.until(65)
  const add = log.find((e) => e.arrivals)
  assert.equal(add?.av, 57.39)
  assert.deepEqual(
    add.arrivals.map((a) => a.hp),
    [671780, 671780],
  )
  assert.deepEqual(
    f.view().foes.map((f) => f.cfg.attackId),
    [4013010, 4012010, 4012010, 5023020],
  )
  for (const en of f.st.enemy.sides.slice(0, 2)) {
    close(en.nextAv, 10000 / 174.24 + 10000 / 132)
    assert.equal(en.armor, 3)
  }
  const later = f.until(182)
  const actions = later.filter((e) => e.enemyMove?.id === 401201001)
  assert.deepEqual(
    actions.map((e) => e.av),
    [133.15, 133.15],
  )
  for (const event of actions) {
    const [hit] = event.incoming
    close(hit.damage.raw, 625.5117 * 3)
    assert.equal(hit.regeneration.base, 15)
  }
  const mark = actions[0].incoming[0].effects.find((e) => e.kind === 'reverberation')
  close(mark.chance, 0.4 * 1.36)
  assert.equal(mark.turns, 1)
  const finale = later.find((e) => e.enemyMove?.id === 401301004)
  assert.equal(finale.av, 172.18)
  assert.equal(finale.enemyMove.scale, (12 + 2 * 4) / 4)
  for (const r of finale.incoming) {
    assert.equal(r.regeneration.base, 20)
    const effect = r.effects.find((e) => e.kind === 'vulnerable')
    assert.equal(effect.amount, 1.2 / 4)
    assert.equal(effect.turns, 2)
  }
  assert.equal(f.find(4012010), -1)
  assert.equal(later.filter((e) => e.defeat).length, 0)
  assert.equal(buildResult(f.st, f.ctx).reinforcements.minionKills, 0)
})

test('11.2.1 only surviving warriors contribute to the split attack, with local level and elite ratios', () => {
  const f = encounter('11.2.1')
  const initial = f.until(60)
  assert.deepEqual(
    initial.find((e) => e.arrivals)?.arrivals.map((a) => a.hp),
    [155523, 155523],
  )
  f.strike(f.find(4012010), 10000)
  const events = f.until(180)
  const finale = events.find((e) => e.enemyMove?.id === 401301004)
  assert.equal(finale.enemyMove.scale, (12 + 4) / 4)
  assert.equal(buildResult(f.st, f.ctx).reinforcements.minionKills, 1)
})

test('a full row replaces the Gryphon summon with Skill01, one free place permits one warrior', () => {
  const archer = { id: 403303002, target: 'prepare', summon: 'archers' }
  const warrior = { id: 401301005, target: 'prepare', summon: 'warriors' }
  const st = { field: { slots: [1, 2, 3, 4, 5] } }
  const ctx = { enemyCount: 5 }
  assert.deepEqual(escortStep(st, ctx, 1, archer), { id: 403303001, target: 'all' })
  assert.deepEqual(escortSpawn(st, ctx, 1, warrior, [6, 7]), [])
  st.field.slots.pop()
  ctx.enemyCount--
  assert.equal(escortStep(st, ctx, 1, archer), archer)
  assert.deepEqual(escortSpawn(st, ctx, 1, warrior, [6, 7]), [{ slot: 6, position: 3, delay: 1 }])
})

test('the Praetor chooses two different warriors belonging to it, never another escort', () => {
  const ctx = {
    members: [{ charId: '1105' }],
    enemyCfg: {},
    enemyCount: 5,
    foes: [{ cfg: {} }, ...[7, 7, 7, 8].map((escortOf) => ({ cfg: { escortOf, attackId: 4012010 } }))],
  }
  const draw = (index) => {
    const st = {
      field: { slots: [7, 1, 2, 3, 4] },
      enemy: { sides: [{}, {}, {}, {}] },
      custom: { 1105: {} },
      shared: {},
      rng: randomState(31, index),
    }
    const move = escortStep(st, ctx, 0, { id: 401301004, split: true })
    assert.equal(move.scale, 20)
    return escortLeaving(st, ctx).join(',')
  }
  const choices = Array.from({ length: 24 }, (_, i) => draw(i))
  assert.deepEqual(new Set(choices), new Set(['1,2', '1,3', '2,3']))
  assert.deepEqual(
    choices,
    Array.from({ length: 24 }, (_, i) => draw(i)),
  )
})

// Monster_W1_Soldier03_00_AI tests the number of other allies. Its
// Skill08 checks the remaining room separately before each summon.
test('11.2.1 the Lieutenant fills the last vacancy and the soldier keeps its slot after warrior absorption', () => {
  const stage = catalog.stages.find((s) => s.key === '11.2.1')
  for (const focus of [0, 1]) {
    const { enemy } = configuration(withWave(presets[0].profile, stage, focus, false, true))
    const f = encounter('11.2.1', enemy)
    const id = focus ? 6 : 2
    const spawn = (2 * 10000) / 158.4
    const first = spawn + 10000 / 109.56
    const log = f.until(131)
    assert.equal(f.view().enemyCount, 5)
    const summon = log.find((e) => e.arrivals?.some((a) => a.position === id))
    close(summon.timestamp, spawn)
    assert.equal(summon.arrivals.length, 1)
    assert.equal(summon.arrivals[0].hp, 77762)
    const pos = f.find(1002040)
    const { cfg } = f.view().foes[pos]
    close(cfg.spd, 109.56)
    assert.equal(cfg.escortOf, focus)
    close(targetAt(f.st, pos).nextAv, first)
    f.until(186)
    assert.equal(f.view().enemyCount, 3)
    assert.equal(f.st.field.slots[f.find(1002040)], id)
    close(targetAt(f.st, f.find(1002040)).nextAv, first)
    const events = f.until(245)
    const ammo = events.filter((e) => e.enemyMove?.id === 100204001)
    assert.equal(ammo.length, 1)
    assert.equal(ammo[0].position, id)
    close(ammo[0].timestamp, first)
    assert.equal(ammo[0].incoming[0].regeneration.base, 10)
    close(ammo[0].incoming[0].damage.raw, 616.22208 * 3)
    assert.equal(f.view().enemyCount, 5)
    assert.equal(new Set(f.st.field.slots).size, 5)
  }
})
