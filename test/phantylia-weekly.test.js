import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { makeEnemy } from '../server/enemies.js'
import { advance, castSkill, logToArray } from '../vendor/engine2/sim.js'
import { hpLost } from '../vendor/engine2/enemy-health.js'

// Echo of War 1052036. HardLevelGroup 1 at Lv.82, EliteGroup 2016 = 1.
// MonsterTemplateConfig 8015021 and 8012202, Monster_W2_Huanlong_00_AI.
const atk = 18 * 31.911867
const hp = Math.round(1209 * 163.24046)
const lotusHp = Math.round(139.5 * 163.24046)
function fight(story = false, overrides = {}) {
  const enemy = {
    ...makeEnemy('8015020'),
    level: 82,
    spd: 144,
    maxHp: hp,
    toughness: 480,
    defeatAll: true,
    allowBreak: true,
    ...(story ? { attackId: 8015020, initialAVRatio: 0.5 } : {}),
    ...overrides,
  }
  const { st, ctx, cast } = setup([1002, 1105], {
    cycles: 5,
    enemy,
    stats: [0, 1].map(() => ({ spd: 10, hp: 200000, def: 1200, energyRegen: 0 })),
  })
  const until = (av) => {
    st.pending = null
    for (const u of st.units) u.nextAv = av
    advance(st, ctx)
    return logToArray(st.log)
  }
  const shoot = (position, mult, bar = 0) =>
    castSkill(
      st,
      ctx,
      0,
      {
        ...ctx.members[0].skills.basic,
        hits: [{ dmgType: 'basic', element: 'Wind', mult, scaling: 'atk', target: 'single', position }],
        toughness: { main: bar, focus: position },
        spCost: 0,
        spGain: 0,
      },
      'basic',
      { noSP: true, noEnergy: true },
    )
  return { st, ctx, until, shoot, cast }
}

test('the standard Phantylia profile uses her weekly opening and full initial AV', () => {
  const cfg = makeEnemy('8015020')
  assert.equal(cfg.attackId, 8015021)
  assert.equal(cfg.initialAVRatio ?? 1, 1)
  const f = fight()
  const log = f.until(209)
  const moves = log.filter((e) => e.enemyMove && !e.position)
  assert.deepEqual(
    moves.map((e) => [e.av, e.enemyMove.id]),
    [
      [69.44, 801502101],
      [69.44, 801502104],
      [138.89, 801502102],
      [138.89, 801502103],
      [208.33, 801502101],
      [208.33, 801502103],
    ],
  )
  const arrivals = log.filter((e) => e.arrivals)
  assert.deepEqual(
    arrivals.map((e) => e.av),
    [69.44],
  )
  assert.deepEqual(
    arrivals[0].arrivals.map((a) => [a.position, a.hp, a.bar]),
    [
      [1, lotusHp, 20],
      [2, lotusHp, 20],
    ],
  )
  assert.equal(moves[1].incoming, undefined)
  const hits = moves.filter((e) => e.incoming)
  assert.deepEqual(
    hits.map((e) => e.incoming.length),
    [1, 2, 1, 1, 1],
  )
  for (const [j, e] of hits.entries())
    for (const r of e.incoming) {
      close(r.damage.raw, atk * [3, 2.8, 3, 3, 3][j])
      close(r.regeneration.base, [10, 10, 15, 10, 15][j])
    }
  close(hits[2].incoming[0].effects[0].delay, 300)
  const drain = log.filter((e) => e.enemyMove?.id === 801220201)
  assert.deepEqual(
    drain.map((e) => [e.av, e.position, e.enemyMove.spLost]),
    [
      [104.17, 1, 1],
      [138.89, 2, 1],
      [173.61, 1, 1],
      [208.33, 2, 1],
    ],
  )
  assert.ok(drain.every((e) => !e.incoming))
  assert.equal(f.st.sp, 1)
})

test('weekly 104 replaces one lost lotus at half AV while the surviving lotus keeps its clock', () => {
  const f = fight()
  f.until(130)
  f.st.sp = 1
  f.shoot(2, 2000)
  assert.equal(logToArray(f.st.log).find((e) => e.defeat).defeat.lotusSP, 3)
  assert.equal(f.st.sp, 4)
  const log = f.until(248)
  const next = log.find((e) => e.arrivals && e.av > 100)
  assert.equal(next.av, 208.33)
  assert.equal(log.findLast((e) => e.enemyMove && !e.position).enemyMove.id, 801502104)
  assert.deepEqual(
    next.arrivals.map((a) => a.position),
    [2],
  )
  const last = log.filter((e) => e.av > 240 && e.enemyMove?.id === 801220201)
  assert.deepEqual(
    last.map((e) => [e.av, e.position]),
    [
      [243.06, 1],
      [243.06, 2],
    ],
  )
})

test('a weekly lotus heals half its maximum HP, without damaging the party', () => {
  const f = fight()
  f.until(80)
  f.shoot(1, 30)
  const before = hpLost(f.st.enemy.sides[0])
  assert.ok(before > lotusHp / 2 && before < lotusHp)
  const drain = f.until(110).find((e) => e.enemyMove?.id === 801220201)
  assert.equal(drain.incoming, undefined)
  close(drain.enemyMove.healing, lotusHp / 2)
  close(hpLost(f.st.enemy.sides[0]), before - lotusHp / 2)
})

test('weekly Phantylia restarts on break with Skill01 and substitutes Skill03 when both lotuses survive', () => {
  const f = fight(false, { toughness: 30 })
  f.until(80)
  f.cast('basic')
  assert.equal(f.st.enemy.broken, true)
  const pair = f.until(165).filter((e) => e.enemyMove && !e.position && e.av > 100)
  assert.deepEqual(
    pair.map((e) => e.enemyMove.id),
    [801502101, 801502103],
  )
})

test('only 8015020 keeps a 30% HP floor through the first pair and releases it on the first Skill02', () => {
  const f = fight(true, { maxHp: 1000 })
  const rawFirst = f.shoot(0, 5).hits[0].dmg
  assert.ok(rawFirst > 1000)
  close(hpLost(f.st.enemy), 700)
  close(f.st.enemy.storyBlocked, rawFirst - 700)
  const first = f.until(60).filter((e) => e.enemyMove && !e.position)
  assert.deepEqual(
    first.map((e) => [e.av, e.enemyMove.id]),
    [
      [34.72, 801502004],
      [34.72, 801502001],
    ],
  )
  close(first[1].incoming[0].damage.raw, 3 * 15 * 31.911867)
  f.shoot(0, 5)
  close(hpLost(f.st.enemy), 700)
  close(f.st.shared.hpDamage, 700)
  const log = f.until(106)
  assert.equal(log.find((e) => e.enemyMove?.id === 801502002).av, 104.17)
  f.shoot(0, 5)
  const kills = logToArray(f.st.log).filter((e) => e.defeat && !e.position)
  assert.equal(kills.length, 1)
  close(f.st.shared.hpDamage, 1000)
})

test('weekly 8015021 can be defeated before her first turn and need not create a lotus', () => {
  const f = fight(false, { maxHp: 1000 })
  f.shoot(0, 5)
  const log = f.until(100)
  assert.equal(log.filter((e) => e.defeat && !e.position).length, 1)
  assert.equal(
    log.some((e) => e.arrivals || e.enemyMove),
    false,
  )
  close(f.st.shared.hpDamage, 1000)
})

test('a disabled attack model does not impose the scripted story lock', () => {
  const f = fight(true, { maxHp: 1000, attacks: 'off' })
  f.shoot(0, 5)
  const log = f.until(100)
  assert.equal(log.filter((e) => e.defeat && !e.position).length, 1)
  close(f.st.shared.hpDamage, 1000)
})

test('a lotus recovering from a break skips its heal but still takes one SP', () => {
  const f = fight()
  f.until(80)
  f.shoot(1, 1, 60)
  assert.equal(f.st.enemy.sides[0].broken, true)
  const log = f.until(127)
  const drain = log.find((e) => e.enemyMove?.id === 801220201)
  assert.equal(drain.recovered, true)
  assert.equal(drain.enemyMove.healing, undefined)
  assert.equal(drain.enemyMove.spLost, 1)
})

// Monster_W2_Huanlong_00_Ability.json #L128-L216, #L11414-L11438.
// Mainline enters at AIFlag 5. OnBeingBreak redirects 1..5 to 1
// (normal cycle), but 6..10 to 7 (the second scripted pair).
// Monster_W2_Huanlong_00_AI.json #L17-L889 defines the actions.
test('breaking story Phantylia before she moves starts the normal pair and keeps the floor through Skill01', () => {
  const f = fight(true, { toughness: 30 })
  f.until(20)
  f.cast('basic')
  assert.equal(f.st.enemy.broken, true)
  const pair = f.until(60).filter((e) => e.enemyMove && !e.position)
  assert.deepEqual(
    pair.map((e) => e.enemyMove.id),
    [801502001, 801502004],
  )
  f.shoot(0, 2000)
  close(hpLost(f.st.enemy), hp * 0.7)
  const second = f.until(125).filter((e) => e.enemyMove && !e.position && e.av > 60 && e.av <= 125)
  assert.deepEqual(
    second.map((e) => e.enemyMove.id),
    [801502002, 801502003],
  )
  f.shoot(0, 2000)
  assert.equal(logToArray(f.st.log).filter((e) => e.defeat && !e.position).length, 1)
})

test('a story break after the second pair repeats Skill02 and Skill01 before the scripted delaying attack', () => {
  const f = fight(true, { toughness: 30 })
  f.until(112)
  f.cast('basic')
  assert.equal(f.st.enemy.broken, true)
  const moves = f.until(266).filter((e) => e.enemyMove && !e.position && e.av > 112 && e.av <= 266)
  assert.deepEqual(
    moves.map((e) => e.enemyMove.id),
    [801502002, 801502001, 801502003, 801502001],
  )
})
