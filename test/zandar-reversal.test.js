import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { opponentProfile } from '../shared/opponent-profile.js'
import { changeEnemy, resizeFormation } from '../shared/formation.js'
import { configuration, run } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { setup, close } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { randomState } from '../vendor/engine2/random.js'
import { changeMode, creationTime } from '../vendor/engine2/zandar.js'

// BattleEvent 20028 is the clock for Infinite Recursion. Its first turn
// has half the usual cost. Skill16 is 5 * 20% of 1800% ATK, split evenly.
// https://honkai-star-rail.fandom.com/wiki/First_Genius%2C_Entelechy%2C_Zandar
const stage = catalog.stages.find((s) => s.key === '11.1.2')
const profile = withWave(presets[0].profile, stage, 0, false, true)
const first = 100 + 5000 / 210
const period = 10000 / 210
const atk = 18 * 34.23456
const events = (f) => logToArray(f.st.log)
const bursts = (f) => events(f).filter((e) => e.enemyMove?.id === 404401010)

function room(ids = [1105, 1106, 1009, 1211], options = {}) {
  return setup(ids, {
    enemy: { ...configuration(profile).enemy, ...options.enemy },
    options: { details: true },
    stats: ids.map(() => ({
      spd: 20,
      atk: 2120,
      hp: 50000,
      def: 1120,
      energyRegen: 0.2,
      effectRes: options.res ?? 0,
    })),
  })
}
function stopAt(f, time) {
  f.st.pending = null
  for (const u of f.st.units) u.nextAv = 900
  f.st.units[0].nextAv = time
  advance(f.st, f.ctx)
}
// Isolate the independent boss clock from ordinary enemy turns. Use real
// field slots and remove a target via the usual damage and defeat pipeline.
function inDiscussion(ids, options) {
  const f = room(ids, options)
  f.st.av = 100
  f.st.enemy.zandarCount = 4
  changeMode(f.st, combatView(f.st, f.ctx))
  for (const foe of [f.st.enemy, ...f.st.enemy.sides]) foe.nextAv = 800
  return f
}
function defeat(f, position = 1) {
  const h = {
    dmgType: 'basic',
    element: 'Thunder',
    scaling: 'atk',
    target: 'aoe',
    position,
    mult: 400000 / 900,
  }
  castSkill(f.st, f.ctx, 0, { ...f.ctx.members[0].skills.basic, hits: [h], toughness: {}, spCost: 0 }, 'A', {
    noEnergy: true,
    noSP: true,
  })
}
function finish(f, throughTurn = false) {
  f.st.enemy.zandarCount = 9
  defeat(f)
  assert.equal(f.st.enemy.zandarSwitches, 2)
  const time = f.st.av
  if (throughTurn) stopAt(f, time + 120)
  else advance(f.st, { ...f.ctx, totalAV: time })
  return bursts(f)[0]
}

test('the tenth defeat queues one five-hit Skill16 at the same AV, including with zero enhancements', () => {
  const f = inDiscussion()
  for (let i = 0; i < 9; i++) defeat(f)
  assert.equal(f.st.enemy.zandarCount, 9)
  assert.equal(bursts(f).length, 0)
  defeat(f)
  stopAt(f, 101)
  const [e] = bursts(f)
  assert.ok(e)
  assert.equal(e.av, 100)
  assert.equal(e.extraAction, true)
  assert.equal(e.enemyMove.reload, 0)
  assert.equal(e.enemyMove.hits, 5)
  assert.equal(e.enemyMove.split, 4)
  assert.equal(e.incoming.length, 4)
  for (const h of e.incoming) {
    close(h.damage.raw, (atk * 18) / 4)
    close(h.damage.taken, (atk * 18) / 4 / 2)
    assert.equal(h.regeneration.base, 15)
    close(h.regeneration.generated, 18)
    assert.equal(h.effects, undefined)
  }
  assert.equal(f.st.enemy.sides.length, 0)
  assert.equal(buildResult(f.st, f.ctx).reinforcements.minionKills, 10)
  assert.equal(events(f).filter((e) => e.defeat).length, 10)
  stopAt(f, 141.2)
  assert.equal(bursts(f).length, 1)
  assert.equal(f.st.enemy.sides.length, 2)
  close(creationTime(f.st), 200)
})

test('20028 runs only in Disputation. Reload raises damage 40% per stack and selects distinct targets', () => {
  const f = inDiscussion()
  close(creationTime(f.st), first)
  stopAt(f, first - 0.01)
  assert.equal(f.st.enemy.zandarReload, 0)
  stopAt(f, first + 0.01)
  assert.equal(f.st.enemy.zandarReload, 1)
  const copy = { ctx: f.ctx, st: cloneState(f.st) }
  stopAt(f, first + period + 0.01)
  assert.equal(copy.st.enemy.zandarReload, 1)
  assert.equal(f.st.enemy.zandarReload, 2)
  const e = finish(f)
  assert.equal(e.enemyMove.reload, 2)
  close(e.enemyMove.scale, (18 * 1.8) / 4)
  const affected = e.incoming.filter((h) => h.effects?.length)
  assert.equal(affected.length, 2)
  for (const h of affected) {
    const [effect] = h.effects
    assert.equal(effect.kind, 'entangle')
    assert.equal(effect.stacks, 1)
    assert.equal(effect.turns, 1)
    close(effect.delay, 250)
    close(f.st.custom[h.charId].threats.entangle.raw, atk * 0.6)
  }
  assert.deepEqual(
    events(f)
      .filter((e) => e.zandar?.mode === 'disputation')
      .map((e) => e.zandar.reload),
    [1, 2],
  )
  close(creationTime(f.st), e.av + 7000 / 170)
  assert.equal(f.st.enemy.zandarReload, undefined)
  assert.equal(f.st.enemy.reversal, undefined)
})

test('a resisted Entanglement does not prevent the split attack, drain its energy or reroll the victim', () => {
  const f = inDiscussion([1105, 1106], { res: 1 })
  stopAt(f, first + 3 * period + 0.02)
  const e = finish(f)
  assert.equal(e.enemyMove.reload, 4)
  assert.equal(e.incoming.length, 2)
  for (const h of e.incoming) {
    close(h.damage.raw, (atk * 18 * 2.6) / 2)
    close(h.regeneration.generated, 18)
    assert.deepEqual(h.effects, [{ kind: 'entangle', success: false, chance: 0 }])
  }
})

test('an all-target split can hit a spirit as well as its master. Selection by seed replays exactly', () => {
  function sample(seed) {
    const f = inDiscussion([8007, 1105])
    f.cast('skill')
    f.st.rng = randomState(seed, 0)
    stopAt(f, first + 0.02)
    const e = finish(f)
    assert.equal(e.enemyMove.split, 3)
    assert.equal(e.incoming.length, 3)
    assert.equal(e.incoming.filter((h) => h.effects).length, 1)
    for (const h of e.incoming) close(h.damage.raw, (atk * 18 * 1.4) / 3)
    return e.incoming.find((h) => h.effects).charId
  }
  const targets = Array.from({ length: 24 }, (_, i) => sample(i))
  assert.equal(new Set(targets).size, 3)
  assert.deepEqual(
    Array.from({ length: 24 }, (_, i) => sample(i)),
    targets,
  )
})

test('disabling enemy attacks keeps the mode transition but never schedules a combat packet', () => {
  const f = inDiscussion([1105], { enemy: { attacks: 'off' } })
  stopAt(f, first + 0.01)
  assert.equal(finish(f), undefined)
  assert.equal(f.st.enemy.reversal, undefined)
  assert.equal(f.st.enemy.zandarSwitches, 2)
  assert.equal(f.st.units[0].custom.enemyEnergy, undefined)
})

test('Entanglement ticks on Mem’s own timer without losing the action or granting another attack reward', () => {
  const f = inDiscussion([8007, 1105])
  f.cast('skill')
  f.st.rng = randomState(0, 0)
  stopAt(f, first + 0.02)
  const e = finish(f, true)
  assert.ok(e.incoming.find((h) => h.owner === '8007')?.effects?.[0].success)
  const tick = events(f).find((e) => e.affliction?.kind === 'entangle')
  assert.equal(tick.affliction.incoming[0].owner, '8007')
  assert.equal(f.st.custom[8007].sprite.threats.entangle, undefined)
  assert.equal(tick.affliction.incoming[0].regeneration, undefined)
  assert.ok(events(f).some((e) => e.av === tick.av && e.action !== 'affliction' && e.charId === '8007'))
})

test('Creation immediately advances a Warrior. The first hit heals up to half its own HP before attacking for +30%', () => {
  for (const missing of [12345, 100000]) {
    const f = room([1105])
    stopAt(f, 42)
    const side = f.st.enemy.sides[0]
    side.damage = missing
    stopAt(f, 48)
    const [grant, attack] = events(f).slice(-2)
    assert.equal(grant.enemyMove.id, 404401002)
    assert.equal(grant.enemyMove.helping, 1)
    assert.equal(attack.enemyMove.id, 401201001)
    assert.equal(attack.av, 47.35)
    assert.equal(attack.av, grant.av)
    close(attack.potentialHeal, Math.min(missing, 155523 / 2))
    close(side.healed, Math.min(missing, 155523 / 2))
    close(attack.enemyMove.strength, atk * 1.3)
    assert.equal(attack.incoming[0].regeneration.base, 15)
  }
})

test('Potential on a regular neighbour restores required HP and is auditable just like a summon heal', () => {
  const p = structuredClone(presets[1].profile)
  p.options.beamWidth = 1
  p.battle.cycles = 1
  p.battle.startEnergyPct = 0
  p.team = ['1217', '1221', '1107'].map(makeMember)
  const zandar = opponentProfile({ attackId: 4044010, level: 95 })
  const reaver = opponentProfile({ attackId: 8012010, level: 95 })
  p.enemy = resizeFormation({ ...changeEnemy(p.enemy, 0, zandar), defeatAll: true }, 2)
  p.enemy = changeEnemy(p.enemy, 1, { ...reaver, maxHp: 1e6 })
  const r = run(p)
  const turns = r.timeline.filter((e) => e.potentialHeal)
  assert.ok(turns.length)
  assert.ok(turns.every((e) => e.position === 1))
  const total = turns.reduce((n, e) => n + e.potentialHeal, 0)
  close(r.byTarget[1].healed, total)
  close(r.reinforcements.healed, total)
  inspectReport(r, p)
})

test('single-target Antinomy excludes the spirit, even after an unrestricted ten-hit volley', () => {
  const f = room([8007])
  f.cast('skill')
  f.st.enemy.attackTurn = 1
  stopAt(f, 49)
  const cast = events(f).find((e) => e.enemyMove?.id === 404401003)
  const volley = events(f).find((e) => e.enemyMove?.id === 404401004)
  assert.equal(volley.incoming.length, 2)
  assert.equal(cast.incoming[0].charId, '8007')
  assert.equal(cast.incoming[0].regeneration.base, 10)
  assert.ok(cast.incoming[0].antinomy)
  assert.ok(cast.targeting.odds.every((o) => o.charId === '8007'))
})

test('two allied deaths before an Axe can act grant exactly one revenge attack, followed by an ordinary extra turn', () => {
  const f = inDiscussion()
  f.st.enemy.zandarStorm = true
  defeat(f)
  defeat(f, 3)
  const axe = f.st.enemy.sides.find((s) => s.minion === 'axe')
  assert.equal(axe.nextAv, 100)
  assert.equal(axe.vengeance, true)
  stopAt(f, 101)
  const actions = events(f).filter((e) => e.enemyMove)
  assert.deepEqual(
    actions.map((e) => e.enemyMove.id),
    [403203002, 403203001],
  )
  assert.equal(actions[0].av, 100)
  assert.equal(actions[1].av, 100)
  assert.equal(actions[0].incoming.length, 4)
  for (const h of actions[0].incoming) {
    // MonsterConfig 403203002 reduces AttackBase by its own stage ratio.
    close(h.damage.raw, (atk * 0.714286 * 14) / 4)
    assert.equal(h.regeneration.base, 10)
  }
  assert.equal(axe.vengeance, undefined)
})

test('a broken, frozen, or defeated Axe cannot avenge. A replacement does not inherit the trigger', () => {
  for (const testCase of ['break', 'freeze', 'defeat']) {
    const f = inDiscussion([1001])
    const axe = f.st.enemy.sides.find((s) => s.minion === 'axe')
    if (testCase === 'break') axe.broken = true
    if (testCase === 'freeze') f.st.custom[1001].frozen = [0, 0, 1, 0, 0]
    defeat(f, testCase === 'defeat' ? axe.position : 1)
    stopAt(f, 101)
    const next = f.st.enemy.sides.find((s) => s.minion === 'axe')
    assert.ok(next)
    assert.equal(next.vengeance, undefined)
    assert.ok(next.nextAv > 101)
    assert.equal(events(f).filter((e) => e.enemyMove?.id === 403203002).length, 0)
  }
})

test('full hall encounter has one reload clock per Disputation and no pending volley after a new Evolution', () => {
  const team = presets.find((p) => p.profile.team[0].charId === '1221')
  const p = withWave(team.profile, stage, 0, false, true)
  p.battle.cycles = 5
  p.options.beamWidth = 1
  const result = run(p)
  inspectReport(result, p)
  let since,
    stacks,
    attacks = 0,
    ready
  for (const e of result.timeline) {
    if (e.zandar?.switched) {
      assert.equal(ready, undefined)
      if (e.zandar.mode === 'disputation') {
        assert.equal(since, undefined)
        since = e.av
        stacks = 0
      } else {
        assert.ok(since != null)
        ready = e.av
        since = undefined
      }
    } else if (e.zandar?.reload != null && e.arrivals?.length === 0) {
      assert.ok(since != null)
      close(e.av, since + (stacks + 0.5) * period)
      assert.equal(e.zandar.reload, ++stacks)
    }
    if (e.enemyMove?.id === 404401010) {
      assert.equal(e.av, ready)
      assert.equal(e.enemyMove.reload, stacks)
      attacks++
      ready = undefined
    }
  }
  assert.ok(attacks > 0)
  assert.equal(ready, undefined)
})

test('Skill16 removes freeze and imprisonment from the caster, restoring broken Toughness before the discharge', () => {
  const f = inDiscussion([1001])
  const boss = f.st.enemy
  boss.toughness = 0
  boss.broken = true
  f.st.custom[1001].frozen = [1, 0, 0, 0, 0]
  boss.debuffs.push(
    { key: 'welt:prison', stat: 'slow', value: 0.1, stacks: 1 },
    { key: 'kept', stat: 'defDown', value: 0.2, stacks: 1 },
  )
  const burst = finish(f)
  assert.equal(burst.enemyMove.id, 404401010)
  assert.equal(boss.broken, false)
  assert.equal(boss.toughness, 600)
  assert.equal(f.st.custom[1001].frozen[0], 0)
  assert.ok(!boss.debuffs.some((b) => b.key === 'welt:prison'))
  assert.ok(boss.debuffs.some((b) => b.key === 'kept'))
})
