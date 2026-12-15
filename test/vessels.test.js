import assert from 'node:assert/strict'
import test from 'node:test'
import { absorbCorroded } from '../vendor/engine2/corrosion.js'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { hpLost } from '../vendor/engine2/enemy-health.js'
import { armorMultiplier } from '../vendor/engine2/war-armor.js'
import { targetAt } from '../vendor/engine2/targets.js'

// MoC 1037, 11.2.2. The two normal Vessel variants hold 2% of the
// current HP each. Silent Sorrow holds 5% per replacement instead.
// https://honkai-star-rail.fandom.com/wiki/Flame_Reaver_of_the_Deepest_Dark
const hp = 1944040
const blast = 403202001,
  area = 403202002,
  charged = 403202003
const foe = (e) => e.enemyMove?.attackId === 4034010
const moves = (log) => log.filter(foe).map((e) => e.enemyMove.id)

function encounter() {
  const stage = catalog.stages.find((s) => s.key === '11.2.2')
  const enemy = configuration(withWave(presets[0].profile, stage, 0, false, true)).enemy
  const ids = [1106, 1211, 1105, 1402]
  const { st, ctx } = setup(ids, {
    enemy,
    stats: ids.map(() => ({ hp: 60000, def: 1200, energyRegen: 0 })),
    options: { details: true },
  })
  function until(av, state = st) {
    state.pending = null
    for (const u of state.units) u.nextAv = av
    advance(state, ctx)
    return logToArray(state.log)
  }
  function strike(targets, mult = 1e5, bar = 0) {
    const hits = [targets].flat().map((position) => ({
      dmgType: 'basic',
      element: 'Ice',
      scaling: 'atk',
      mult,
      target: 'single',
      position,
    }))
    const skill = { ...ctx.members[0].skills.basic, hits, toughness: { main: bar }, spCost: 0 }
    castSkill(st, ctx, 0, skill, 'A', { noSP: true, noEnergy: true })
  }
  const view = () => combatView(st, ctx)
  const positions = (id) => view().foes.flatMap((f, p) => (f.cfg.attackId === id ? [p] : []))
  const reduction = () => armorMultiplier(st, view(), 0)
  function charge() {
    until(60)
    strike(0)
    return until(125)
  }
  return { st, ctx, until, strike, view, positions, reduction, charge }
}

test('Flame Reaver starts a recoverable band only with the area summon or area assist. It changes with the phase', () => {
  function check(enemy, id, share) {
    assert.equal(enemy.enemyMove.id, id)
    assert.equal(enemy.incoming.length, 4)
    for (const h of enemy.incoming) {
      assert.ok(h.damage.taken > 0)
      close(h.corrosion.before, 0)
      close(h.corrosion.after, share * (h.hpBefore - h.hpAfter))
    }
  }
  for (const second of [false, true]) {
    const f = encounter()
    const [first, area] = f.until(60).filter(foe)
    assert.ok(first.incoming.every((h) => !h.corrosion))
    check(area, 403401002, 0.6)
    assert.equal(absorbCorroded(f.ctx, f.st), 4)
    if (second) {
      f.strike(0)
      const next = f.until(61).filter(foe)[2]
      assert.equal(f.st.enemy.phase, 2)
      check(next, 403401002, 0.8)
      assert.equal(absorbCorroded(f.ctx, f.st), 4)
      check(f.until(125).filter(foe)[4], 403401004, 0.8)
    } else {
      const [blast, all] = f.until(178).filter(foe).slice(3, 5)
      assert.equal(blast.enemyMove.id, 403401004)
      assert.ok(blast.incoming.every((h) => !h.corrosion))
      check(all, 403401004, 0.6)
    }
  }
})

test('11.2.2 summons two pairs at one AV. Each pair shares one snapshot of current HP', () => {
  const f = encounter()
  const first = f.until(60)
  assert.deepEqual(
    first.filter(foe).map((e) => [e.av, e.enemyMove.id]),
    [
      [57.39, 403401001],
      [57.39, 403401002],
    ],
  )
  assert.deepEqual(f.positions(blast), [1, 2])
  assert.deepEqual(f.positions(area), [3, 4])
  close(f.st.enemy.selfLoss, hp * (1 - 0.96 ** 2))
  close(f.reduction(), 0.6)
  for (const p of [1, 2, 3, 4]) {
    const { cfg } = f.view().foes[p]
    assert.equal(cfg.maxHp, 143560) // 465 × 0.48 × 321.59464 × 2
    assert.equal(cfg.toughness, 180)
    assert.ok(targetAt(f.st, p).nextAv > 1e12)
  }
  const summons = first.filter((e) => e.vessels?.kind === 'summon')
  close(summons[0].vessels.paid, hp * 0.04)
  close(summons[1].vessels.paid, hp * 0.96 * 0.04)
})

test('two living vessels add 5 energy each to the same recipients, then release 4 stacks at 20 energy total', () => {
  const f = encounter()
  f.until(60)
  const branch = cloneState(f.st)
  const log = f.until(178)
  assert.deepEqual(f.until(178, branch), log)
  assert.deepEqual(moves(log), [403401001, 403401002, 403401003, 403401004, 403401004, 403401006])
  const [first, second, last] = log.filter(foe).slice(-3)
  assert.equal(first.enemyMove.scale, 5)
  assert.equal(first.enemyMove.adjacent, 2.5)
  assert.equal(second.enemyMove.scale, 4)
  assert.equal(second.incoming.length, 4)
  assert.equal(last.enemyMove.scale, 10)
  for (const event of [first, second, last]) {
    assert.equal(event.enemyMove.energy, 20)
    for (const row of event.incoming) assert.equal(row.regeneration.base, 20)
  }
  assert.equal(first.vessels.power, 2)
  assert.equal(second.vessels.power, 4)
  close(first.vessels.healed, hp * 0.04)
  close(second.vessels.healed, hp * 0.96 * 0.04)
  close(hpLost(f.st.enemy), 0)
  assert.equal(f.view().enemyCount, 1)
  assert.equal(log.filter((e) => e.defeat).length, 0)
})

test('a natural vessel death takes 5% MaxHP, drops one layer and cancels only its share of the later assist', () => {
  const f = encounter()
  f.until(60)
  f.strike(f.positions(blast)[0])
  close(f.reduction(), 0.65)
  const log = f.until(116)
  const loss = log.find((e) => e.defeat)?.defeat.vesselLoss
  close(loss.amount, hp * 0.05)
  assert.equal(loss.layers, 7)
  assert.equal(loss.restored, false)
  const first = log.filter(foe).at(-1)
  assert.equal(first.enemyMove.scale, 4.5)
  assert.equal(first.enemyMove.adjacent, 2.25)
  assert.equal(first.enemyMove.energy, 15)
  close(first.vessels.healed, hp * 0.02)
  const last = f.until(180).filter(foe).at(-1)
  assert.equal(last.enemyMove.scale, 8)
  close(hpLost(f.st.enemy), hp * 0.07)
})

test('eliminating both pairs before Roads Mingled restarts the summoning attacks', () => {
  const f = encounter()
  f.until(60)
  for (let i = 0; i < 4; i++) f.strike(1)
  assert.equal(f.view().enemyCount, 1)
  const log = f.until(116)
  assert.deepEqual(moves(log), [403401001, 403401002, 403401001, 403401002])
  assert.equal(f.view().enemyCount, 5)
  close(f.reduction(), 0.8)
  close(hpLost(f.st.enemy), hp * (1 - (0.96 ** 2 - 0.2) * 0.96 ** 2))
})

test('an ordinary death rattle can finish the first bar without granting a boss kill or leaving stale minions', () => {
  const f = encounter()
  f.until(60)
  f.st.enemy.damage = hp - f.st.enemy.selfLoss - 500
  f.strike(1)
  assert.equal(f.st.enemy.phase, 2)
  assert.equal(f.view().enemyCount, 1)
  close(f.reduction(), 0.6)
  const log = f.until(61)
  close(log.find((e) => e.defeat)?.defeat.vesselLoss.amount, 500)
  assert.equal(log.filter((e) => e.defeat).length, 1)
  assert.equal(log.filter((e) => e.phase).length, 1)
  assert.equal(f.positions(area).length, 4)
  assert.equal(f.positions(blast).length, 0)
})

test('phase 2 adds 8 to the 4 absorbed charges and uses the 40-toughness variant only in Silent Sorrow', () => {
  const f = encounter()
  const log = f.charge()
  const [assist, charge] = log.filter(foe).slice(-2)
  assert.equal(assist.enemyMove.scale, 5)
  for (const row of assist.incoming) assert.equal(row.regeneration.base, 30)
  assert.equal(charge.vessels.power, 12)
  close(charge.vessels.paid, hp * 0.2)
  assert.equal(f.positions(charged).length, 4)
  for (const p of f.positions(charged)) {
    assert.equal(f.view().foes[p].cfg.maxHp, 119633)
    assert.equal(f.view().foes[p].cfg.toughness, 120)
  }
  const last = f.until(270).filter(foe).at(-1)
  assert.equal(last.enemyMove.id, 403401007)
  close(last.enemyMove.scale, 3 + 1.6 * 12)
  assert.equal(last.enemyMove.energy, 15)
  close(last.vessels.healed, hp * 0.2)
  close(hpLost(f.st.enemy), 0)
  assert.equal(f.view().enemyCount, 1)
})

test('a charged vessel returns to its report slot at a cost of 5% current HP, not an extra regular death rattle', () => {
  const f = encounter()
  f.charge()
  const p = f.positions(charged)[1]
  const slot = f.st.field.slots[p]
  f.strike(p)
  const loss = logToArray(f.st.log).find((e) => e.defeat)?.defeat.vesselLoss
  assert.equal(loss.restored, true)
  assert.equal(loss.power, 11)
  close(loss.amount, hp * 0.8 * 0.05)
  assert.equal(f.st.field.slots[p], slot)
  assert.equal(targetAt(f.st, p).defeats, 1)
  close(hpLost(targetAt(f.st, p)), 0)
  close(hpLost(f.st.enemy), hp * 0.24)
  close(f.reduction(), 0.65)
  const last = f.until(270).filter(foe).at(-1)
  close(last.enemyMove.scale, 3 + 1.6 * 11)
  close(last.vessels.healed, hp * (0.15 + 0.04))
  close(hpLost(f.st.enemy), hp * 0.05)
  assert.equal(buildResult(f.st, f.ctx).byTarget[slot].defeats, 1)
})

test('breaking the boss during Silent Sorrow dismisses charged vessels with no heal and cancels the finisher', () => {
  const f = encounter()
  f.charge()
  f.strike(0, 0.01, 720)
  assert.equal(f.st.enemy.broken, true)
  assert.equal(f.view().enemyCount, 1)
  assert.equal(f.st.enemy.vesselPower ?? 0, 0)
  close(f.st.enemy.healed, hp * 0.08)
  const log = f.until(355)
  assert.equal(log.filter((e) => e.defeat).length, 0)
  assert.ok(!moves(log).includes(403401007))
})

test('simultaneous deaths on one flank retain all positions and pay from a shared HP snapshot', () => {
  const f = encounter()
  f.charge()
  const original = f.st.field.slots.slice()
  f.strike([2, 4])
  assert.deepEqual(f.st.field.slots, original)
  const losses = logToArray(f.st.log)
    .filter((e) => e.defeat)
    .map((e) => e.defeat.vesselLoss)
  assert.equal(losses.length, 2)
  for (const loss of losses) close(loss.amount, hp * 0.8 * 0.05)
  close(hpLost(f.st.enemy), hp * 0.28)
  assert.equal(f.st.enemy.vesselPower, 10)
  const branch = cloneState(f.st)
  const last = f.until(270).filter(foe).at(-1)
  assert.deepEqual(f.until(270, branch).filter(foe).at(-1), last)
  close(last.vessels.healed, hp * 0.18)
  close(hpLost(f.st.enemy), hp * 0.1)
})

test('the last power still replaces a vessel, later kills grant no additional resurrection', () => {
  const f = encounter()
  f.charge()
  for (let i = 0; i < 3; i++) f.strike([1, 2, 3, 4])
  assert.equal(f.positions(charged).length, 4)
  assert.equal(f.st.enemy.vesselPower, 0)
  close(f.reduction(), 1)
  const cost = hp * (1 - 0.8 ** 4)
  close(hpLost(f.st.enemy), cost)
  f.strike([1, 2, 3, 4])
  assert.equal(f.view().enemyCount, 1)
  close(hpLost(f.st.enemy), cost)
  const last = f.until(270).filter(foe).at(-1)
  assert.equal(last.enemyMove.scale, 3)
  assert.equal(last.vessels.healed, 0)
  close(hpLost(f.st.enemy), cost)
})
