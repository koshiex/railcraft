import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, hookApi, logToArray, ultReady } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { inflict, cleanse } from '../vendor/engine2/enemy-effects.js'

function fight(attackId, ids = [1102], opts = {}) {
  const f = setup(ids, {
    cycles: 2,
    options: { ignoreConditions: false, details: true },
    enemy: { level: 80, spd: 100, initialAVRatio: 0.6, attacks: 'auto', attackId },
    ...opts,
  })
  const next = () => {
    advance(f.st, f.ctx)
    return logToArray(f.st.log)
  }
  return { ...f, next }
}

test('Everwinter Shadewalker advances the ultimate gauge but delays the actual turn by half a bar', () => {
  const f = fight(1022010, [1102], { stats: [{ effectRes: 1 }] })
  const e = f.next().find((e) => e.incoming)
  assert.equal(e.av, 60)
  assert.equal(e.incoming[0].regeneration.credited, 15)
  assert.equal(e.incoming[0].effects[0].delay, 50)
  assert.equal(f.st.av, 150)
  assert.equal(f.st.pending.unit, 0)
})
test('DEF down applies to subsequent hits, expires on recipient turns, and checks target Effect RES', () => {
  for (const res of [0, 1]) {
    const f = fight(1002040, [1102], { stats: [{ effectRes: res }] })
    const before = f.stats().def
    const hit = f.next()[0].incoming[0]
    close(hit.damage.defense, 1000 / (1000 + before))
    assert.equal(hit.effects[0].success, !res)
    close(f.stats().def, before - (!res ? 0.5 * f.ctx.members[0].panel._base.def : 0))
    f.st.enemy.nextAv = 900
    f.act()
    f.act()
    close(f.stats().def, before)
  }
})
test('Wind Shear and Bleed ticks use the source ATK cap and cannot generate more attack energy', () => {
  for (const [attackId, kind, scale] of [
    [2022010, 'wind', 1],
    [1002050, 'bleed', 5],
  ]) {
    const f = fight(attackId, [1102], { stats: [{ hp: 40000, effectRes: 0, def: 1000 }] })
    const events = f.next()
    const tick = events.find((e) => e.affliction)
    assert.equal(tick.av, 100)
    assert.equal(tick.affliction.kind, kind)
    close(tick.affliction.incoming[0].damage.raw, 552.320784 * scale)
    close(tick.affliction.incoming[0].damage.taken, (552.320784 * scale) / 2)
    assert.equal(f.st.units[0].custom.enemyEnergy.attacks, 1)
    assert.equal(f.st.units[0].energy, kind === 'wind' ? 15 : 10)
    assert.ok(!tick.incoming)
  }
})

const freeze = { id: 100501202, position: 0, strength: 500, effect: { kind: 'freeze', chance: 1, scale: 1 } }
test('level-120 attackers use the effect rate of their own difficulty even as a neighbour', () => {
  const { st, ctx } = fight(undefined, [1102], {
    stats: [{ effectRes: 0 }],
    enemy: {
      level: 120,
      spd: 120,
      count: 2,
      sides: [{ level: 120, spd: 120, attackGroup: 'hall', weak: [], res: {}, toughness: 120 }],
    },
  })
  for (const [position, rate] of [
    [0, 0.56],
    [1, 0.5],
  ]) {
    const [proc] = inflict(
      hookApi(st, ctx, 0),
      { ...freeze, position, effect: { kind: 'slow', amount: 0.1, chance: 0.4 } },
      true,
    )
    close(proc.chance, 0.4 * (1 + rate))
  }
})
test('freeze blocks a ready ultimate until thaw, skips that turn and halves the following interval', () => {
  const f = fight(undefined, [1102], { policy: [{ ultMode: 'asap' }], start: 1 })
  const api = hookApi(f.st, f.ctx, 0)
  const [applied] = inflict(api, freeze, true)
  assert.ok(applied.success)
  assert.equal(ultReady(f.st, f.ctx, 0), false)
  const events = f.next()
  const delayed = events.find((e) => e.affliction)
  assert.equal(delayed.affliction.kind, 'freeze')
  assert.equal(delayed.av, 100)
  assert.equal(delayed.affliction.incoming[0].damage.raw, 500)
  assert.equal(events.find((e) => e.action === 'Q').av, 100)
  assert.equal(f.st.av, 150)
})
test('Matrix blocks control for the whole action exactly once, then dispel restores access to the gauge', () => {
  const f = fight(undefined, [1102, 1208], {
    options: { techniques: true },
    start: 1,
    policy: [{ ultMode: 'asap' }],
  })
  const api = hookApi(f.st, f.ctx, 0)
  const first = { ...freeze }
  for (const i of [0, 1]) {
    const [proc] = inflict(hookApi(f.st, f.ctx, i), first, true)
    assert.equal(proc.blocked, '1208')
    assert.equal(proc.success, false)
  }
  assert.ok(ultReady(f.st, f.ctx, 0))
  assert.ok(inflict(api, { ...freeze }, true)[0].success)
  assert.ok(!ultReady(f.st, f.ctx, 0))
  assert.equal(cleanse(api), 'freeze')
  assert.ok(ultReady(f.st, f.ctx, 0))
})
test('a seeded ailment uses enemy EHR and the recipient resistance; deterministic mode respects immunity', () => {
  const f = fight(undefined, [1102], { stats: [{ effectRes: 0.5 }] })
  f.st.rng = randomState(409, 12)
  const proc = inflict(hookApi(f.st, f.ctx, 0), freeze, true)[0]
  close(proc.chance, 0.62)
  assert.ok(Object.keys(f.st.rng.streams).some((s) => s.startsWith('incoming:effect')))
  const g = fight(undefined, [1102], { stats: [{ effectRes: 1 }] })
  assert.equal(inflict(hookApi(g.st, g.ctx, 0), freeze, true)[0].success, false)
})
test('a Huohuo turn-start cleanse can save a frozen teammate before the skipped turn', () => {
  const f = fight(undefined, [1102, 1217], { stats: [{}, { spd: 60 }] })
  assert.ok(inflict(hookApi(f.st, f.ctx, 0), { ...freeze }, true)[0].success)
  const events = f.next()
  assert.equal(f.st.pending.unit, 0)
  assert.equal(f.st.av, 100)
  assert.ok(!events.some((e) => e.affliction))
  assert.equal(f.st.custom[1217].cleanses, 5)
})
test('a Fortified Wager protects Aventurine personally, with a two-turn cooldown', () => {
  const f = fight(undefined, [1304, 1102])
  const api = hookApi(f.st, f.ctx, 0)
  assert.equal(inflict(api, { ...freeze }, true)[0].blocked, '1304')
  assert.ok(inflict(api, { ...freeze }, true)[0].success)
  assert.ok(inflict(api.forUnit(1), { ...freeze }, true)[0].success)
  api.unit.turns += 2
  assert.equal(inflict(api, { ...freeze }, true)[0].blocked, '1304')
})
