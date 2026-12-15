import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration, run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { withWave } from '../shared/hall.js'
import { advance, castSkill, cloneState, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { character, restore } from '../vendor/engine2/health.js'
import { cleanse } from '../vendor/engine2/enemy-effects.js'
import { devourDeath } from '../vendor/engine2/devour.js'

// Monster_W5_Eater_00, MoC 1037. The same Devour links one hero and
// one specific creature, even when the other elite changes formation.
// https://myhsr.wiki/monster/5023020
const eater = 5023020,
  single = 502302001,
  take = 502302002,
  area = 502302004
const turns = (log) => log.filter((e) => e.enemyMove?.attackId === eater)
const changes = (log) => log.flatMap((e) => e.devour ?? [])
const max = 60000

function fight({
  key = '8.1.1',
  ids = [1106, 1211, 1105, 1402],
  cone = false,
  focus,
  force = 0,
  edit,
  auto = true,
} = {}) {
  const stage = catalog.stages.find((s) => s.key === key)
  const enemy = configuration(withWave(presets[0].profile, stage, focus, false, true)).enemy
  if (!auto) enemy.attacks = 'off'
  edit?.(enemy)
  const { st, ctx } = setup(ids, {
    enemy,
    gear: cone ? [{ lightcone: { id: '23024', superimposition: 1 } }] : [],
    stats: ids.map(() => ({ atk: 1800, hp: max, def: 1200, energyRegen: 0 })),
    options: { details: true },
  })
  const view = () => combatView(st, ctx)
  const position = () => view().foes.findIndex((f) => f.cfg.attackId === eater)
  const api = (i = 0, state = st) => hookApi(state, ctx, i)
  if (force != null) api(force).addDebuff({ stat: 'taunt', value: 1, key: 'test:focus' }, position())
  const until = (at, state = st) => {
    state.pending = null
    for (const u of state.units) u.nextAv = at
    advance(state, ctx)
    return logToArray(state.log)
  }
  const strike = ({
    p = position(),
    actor = 1,
    mult = 0.1,
    count = 1,
    bar = 0,
    kind = 'basic',
    state = st,
  } = {}) => {
    const h = { target: p == null ? 'aoe' : 'single', position: p, dmgType: kind, scaling: 'atk', mult }
    const s = {
      ...ctx.members[actor].skills.basic,
      hits: Array(count).fill(h),
      toughness: { main: bar, focus: p },
      spCost: 0,
    }
    return castSkill(state, ctx, actor, s, 'A', { noSP: true, noEnergy: true })
  }
  return { st, ctx, api, until, position, strike, view }
}
test('8.1.1 Devour takes base ATK and clips HP without a second attack, extra energy or a cleanseable debuff', () => {
  const f = fight()
  const log = turns(f.until(71))
  assert.deepEqual(
    log.map((e) => e.enemyMove.id),
    [single, take],
  )
  const [attack, devour] = log
  close(devour.av, 10000 / 144)
  assert.equal(devour.enemyMove.aim, '1106')
  assert.equal(devour.enemyMove.energy, 0)
  assert.ok(!devour.incoming?.length)
  close(attack.incoming[0].regeneration.base, 10)
  close(attack.incoming[0].damage.raw, 580.494708 * 2)
  const [event] = changes(log)
  assert.equal(event.kind, 'take')
  close(event.stolen, 546.84)
  close(event.bonus, 0.5)
  close(event.clipped, (attack.incoming[0].hpAfter - 0.5) * max)
  assert.equal(f.api().custom.hpLimit, 0.5)
  assert.equal(f.api().custom.hpRatio, 0.5)
  close(f.api().stats().atk, 1800 - 546.84)
  cleanse(f.api())
  cleanse(f.api())
  close(f.api().stats().atk, 1800 - 546.84)
  restore(f.api(1), character(f.api()), max)
  assert.equal(f.api().custom.hpRatio, 0.5)
})
test('six separate attacks return a capped 1000, grant 500 for three turns and leave cloned searches untouched', () => {
  const f = fight({ cone: true })
  const [taken] = changes(f.until(71))
  assert.equal(taken.stolen, 1000)
  const branch = cloneState(f.st)
  const one = f.strike({ count: 7 })
  assert.equal(one.devour.length, 1)
  close(one.devour[0].stolen, (5 * 1000) / 6)
  close(f.api().custom.hpLimit, 0.5 + 1 / 12)
  close(f.api().custom.hpRatio, 0.5 + 1 / 12)
  close(f.api(0, branch).stats().atk, 800)
  assert.equal(branch.enemy.devour.left, 6)
  for (let i = 2; i <= 6; i++) {
    const [e] = f.strike({ count: 2 }).devour
    assert.equal(e.left, 6 - i)
    close(e.limit, 0.5 + i / 12)
    close(e.stolen, ((6 - i) * 1000) / 6)
    close(e.healed, 5000)
    close(f.api().stats().atk, 1800 - e.stolen)
    if (i < 6) assert.equal(e.kind, 'return')
    else {
      assert.equal(e.kind, 'release')
      assert.equal(e.beneficiary, '1211')
      assert.equal(e.reward, 500)
      assert.equal(e.turns, 3)
    }
  }
  assert.equal(f.api().custom.hpLimit, undefined)
  close(f.api().custom.hpRatio, 1)
  close(f.api(1).stats().atk, 2300)
  const bonus = f.st.units[1].buffs.find((b) => b.stat === 'atk' && b.value === 500)
  assert.equal(bonus.remaining, 3)
  const repeat = turns(f.until(140))
  assert.deepEqual(
    repeat.map((e) => e.enemyMove.id),
    [single, take, single, take],
  )
  assert.equal(changes(repeat).at(-1).left, 6)
})
test('12.2.1 the side eater keeps the victim across summons, uses the remaining bonus on both moves and frees on break', () => {
  const f = fight({ key: '12.2.1' })
  const opening = turns(f.until(65))
  assert.equal(opening[1].devour[0].position, 1)
  close(opening[0].enemyMove.strength, 625.5117)
  f.strike({ p: 0 })
  const release = f.strike()
  assert.equal(release.devour[0].left, 5)
  const next = turns(f.until(130)).slice(-2)
  assert.deepEqual(
    next.map((e) => e.enemyMove.id),
    [single, area],
  )
  for (const e of next) close(e.enemyMove.strength, 625.5117 * (1 + (0.5 * 5) / 6))
  for (const h of next.at(-1).incoming) close(h.regeneration.base, 5)
  const [clear] = f.strike({ bar: 540 }).devour
  assert.equal(clear.kind, 'break')
  assert.equal(clear.victim, '1106')
  assert.equal(clear.beneficiary, '1211')
  close(clear.reward, 546.84 / 2)
  close(f.api(1).stats().atk, 1800 + 546.84 / 2)
  close(f.api().stats().atk, 1800)
  assert.equal(f.api().custom.hpLimit, undefined)
})
test('a DoT tick and additional damage do not progress the counter', () => {
  const f = fight()
  f.until(71)
  f.st.enemy.dots.push({
    name: 'Burn',
    owner: 1,
    remaining: 1,
    position: 0,
    hit: { dmgType: 'dot', element: 'Fire', scaling: 'atk', mult: 0.1, position: 0, target: 'single' },
  })
  const log = f.until(140)
  assert.ok(log.some((e) => e.hits.some((h) => h.type === 'dot')))
  assert.equal(changes(log).length, 1)
  assert.equal(f.st.enemy.devour.left, 6)
  const passive = f.strike({ kind: 'additional' })
  assert.ok(!passive.devour)
  assert.equal(f.st.enemy.devour.left, 6)
})
test('a Weakness Break releases the victim even without a confirmed direct attack on that target', () => {
  const f = fight()
  f.until(71)
  const hero = f.ctx.members[1]
  const s = {
    ...hero.skills.basic,
    hits: [{ target: 'bounce', dmgType: 'basic', mult: 0.1, scaling: 'atk' }],
    toughness: { random: 1620 },
  }
  const entry = castSkill(f.st, f.ctx, 1, s, 'A', { noSP: true, noEnergy: true })
  assert.ok(entry.hits[0].uncertainTarget)
  assert.ok(f.st.enemy.broken)
  assert.equal(entry.devour[0].kind, 'break')
  assert.equal(entry.devour[0].beneficiary, '1211')
  close(f.api().custom.hpRatio, 1)
})
test('8.1.2 Robin’s additional ultimate damage does not count as another attack', () => {
  const stage = catalog.stages.find((s) => s.key === '8.1.2')
  const profile = withWave(presets[25].profile, stage, 0, true, true)
  const report = run(profile)
  const riders = report.timeline.filter((e) => e.action === 'custom' && e.charId === '1309')
  assert.ok(riders.length > 0)
  assert.ok(riders.every((e) => !e.devour))
  inspectReport(report, profile)
})
test('defeating the eater returns the outstanding HP and rewards the actual killer exactly once', () => {
  const f = fight()
  f.until(71)
  f.strike()
  f.strike({ mult: 1e5, actor: 2 })
  const log = logToArray(f.st.log)
  const removed = changes(log)
  assert.deepEqual(
    removed.map((e) => e.kind),
    ['take', 'return', 'death'],
  )
  const [death] = log.find((e) => e.defeat).devour
  assert.equal(death.beneficiary, '1105')
  close(death.reward, 273.42)
  close(death.healed, (max * 5) / 12)
  close(f.api().custom.hpRatio, 1)
  close(f.api(2).stats().atk, 1800 + 273.42)
  assert.equal(f.position(), -1)
})
test('the sixth counter to 001 reopens 002 before the second action at the same AV', () => {
  const f = fight({ ids: [1221, 1211, 1105, 1402] })
  for (const side of f.st.enemy.sides) side.nextAv = 250
  f.until(71)
  for (let i = 0; i < 5; i++) f.strike()
  const log = f.until(140)
  const same = log.filter((e) => e.av === 138.89)
  assert.deepEqual(
    turns(same).map((e) => e.enemyMove.id),
    [single, take],
  )
  assert.deepEqual(
    changes(same).map((d) => d.kind),
    ['release', 'take'],
  )
  assert.equal(changes(same)[0].beneficiary, '1221')
})
test('8.1.2 the link follows a promoted enemy while reports keep its original position', () => {
  const f = fight({ key: '8.1.2', focus: 1 })
  const [start] = changes(f.until(71))
  assert.equal(start.position, 1)
  assert.equal(f.position(), 1)
  f.strike({ p: 0, mult: 1e5 })
  assert.equal(f.position(), 0)
  assert.equal(f.st.enemy.devour.left, 6)
  const [moved] = f.strike().devour
  assert.equal(moved.position, start.position)
  assert.equal(moved.left, 5)
  assert.equal(moved.victim, start.victim)
  close(f.api().custom.hpLimit, 7 / 12)
})
test('two Eaters cannot mark the same taunting hero and keep independent returns on area attacks', () => {
  function edit(e) {
    const foe = Object.fromEntries(Object.keys(e.sides[0]).map((k) => [k, e[k]]))
    e.sides = [foe]
    e.count = 2
  }
  const forced = fight({ edit })
  forced.api().addDebuff({ stat: 'taunt', value: 1, key: 'test:focus' }, 1)
  const moves = turns(forced.until(71))
  assert.deepEqual(
    moves.map((e) => e.enemyMove.id),
    [single, take, single, area],
  )
  assert.equal(changes(moves).length, 1)
  const free = fight({ edit, force: null })
  const victims = changes(free.until(71)).map((d) => d.victim)
  assert.equal(new Set(victims).size, 2)
  const limited = () => victims.map((id) => free.st.custom[id].hpLimit)
  assert.deepEqual(limited(), [0.5, 0.5])
  free.strike({ p: 0 })
  close(limited()[0], 7 / 12)
  close(limited()[1], 0.5)
  const aoe = free.strike({ p: null, count: 3 })
  assert.deepEqual(
    aoe.devour.map((e) => e.left),
    [4, 5],
  )
  close(limited()[0], 8 / 12)
  close(limited()[1], 7 / 12)
})
test('a defeat with no party kill credit restores the victim without rewarding a fallback actor', () => {
  const f = fight()
  f.until(71)
  const entry = {}
  devourDeath(f.api(), 0, entry, null)
  devourDeath(f.api(), 0, entry, null)
  assert.equal(entry.devour.length, 1)
  assert.equal(entry.devour[0].kind, 'death')
  assert.equal(entry.devour[0].beneficiary, undefined)
  assert.equal(entry.devour[0].reward, undefined)
  assert.equal(f.api().custom.hpLimit, undefined)
  close(f.api().custom.hpRatio, 1)
  close(f.api().stats().atk, 1800)
})
test('disabling incoming attacks disables Devour too', () => {
  const f = fight({ auto: false })
  assert.equal(changes(f.until(170)).length, 0)
  assert.equal(f.api().custom.hpLimit, undefined)
})
