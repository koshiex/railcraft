import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomState } from '../vendor/engine2/random.js'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  castSkill,
  combatStats,
  initialState,
  logToArray,
  startBattle,
  ultReady,
} from '../vendor/engine2/sim.js'

// Reference multipliers at E0, levels 6/10/10/10. Equal combat levels,
// zero RES, intact bar. No crit, traces or gear in the entered panel.
function scene(
  ids,
  {
    count = 1,
    target = 'first',
    speed = 10,
    enemySpd = 100,
    cycles = 1,
    rank = 0,
    cone,
    techniques = false,
    allowBreak = false,
    ignoreConditions = true,
    policy,
    energy = 0,
    sample,
  } = {},
) {
  const ctx = buildContext(
    DATA,
    {
      team: ids.map((id, i) => ({
        charId: String(id),
        level: 80,
        eidolon: i === 0 ? rank : 0,
        relics: null,
        lightcone: i === 0 && cone ? { id: cone, superimposition: 1 } : null,
        statOverrides: {
          spd: speed,
          atk: 1000,
          def: 2000,
          hp: 5000,
          critRate: 0,
          critDmg: 0,
          elementDmg: 0,
          energyRegen: 0,
        },
        policy: { mode: 'basicOnly', ultMode: 'off', ...policy },
      })),
      enemy: {
        count,
        spd: enemySpd,
        level: 80,
        res: { Ice: 0, Physical: 0 },
        weak: ['Ice', 'Physical'],
        toughness: 30,
        allowBreak,
        incoming: target ? { target, energy: 0, hpLoss: 0 } : undefined,
      },
      battle: { cycles, startEnergyPct: energy, startSP: 4, maxSP: 5 },
      options: { techniques, ignoreConditions },
    },
    OVERRIDES,
  )
  const state = initialState(ctx)
  if (sample != null) state.rng = randomState(723, sample)
  startBattle(state, ctx)
  return {
    state,
    ctx,
    stats: () => combatStats(state, ctx, 0),
    cast: (slot, i = 0) => castSkill(state, ctx, i, ctx.members[i].skills[slot], slot === 'ult' ? 'Q' : 'E'),
    play: () => {
      advance(state, ctx)
      while (!state.done) {
        applyDecision(state, ctx, state.pending.options[0])
        advance(state, ctx)
      }
      return logToArray(state.log)
    },
  }
}
const reactions = (events, id) => events.filter((t) => t.action === 'F' && t.charId === String(id))
const close = (x, y) => assert.ok(Math.abs(x - y) < 0.06, x + ' != ' + y)
// https://www.prydwen.gg/star-rail/characters/clara/
test('Svarog does not counter a dummy. Each retaliation tags only its attacker, E1 preserves the tag', () => {
  const blank = scene([1107], { target: null })
  assert.equal(reactions(blank.play(), 1107).length, 0)
  close(blank.cast('skill').damage, 540)
  for (const rank of [0, 1]) {
    const { play, cast, state } = scene([1107], { count: 3, rank })
    const [event] = reactions(play(), 1107)
    close(event.damage, 450 * 1.6 * 1.3)
    close(state.units[0].energy, 5)
    close(cast('skill').damage, 450 * 1.2 * 4)
    close(cast('skill').damage, 450 * 1.2 * (rank ? 4 : 3))
  }
})
test('Clara Ultimate enhances just two attacks with adjacent splash, including hits against another ally', () => {
  const { play, cast } = scene([1102, 1107], { count: 3, cycles: 3 })
  cast('ult', 1)
  const counters = reactions(play(), 1107)
  assert.deepEqual(
    counters.map((t) => t.av),
    [100, 200],
  )
  for (const e of counters) close(e.damage, 450 * (1.6 + 1.6) * 1.3 * 2)
})
test('Re-breaking during the enemy action preserves the quarter-turn delay', () => {
  const { play } = scene([1107], { allowBreak: true, cycles: 4 })
  const entries = play().filter((t) => t.action === 'enemy')
  assert.deepEqual(
    entries.map((t) => t.av),
    [100, 225, 350],
  )
  assert.equal(entries[1].incoming.length, 1)
})
test('Something Irreplaceable requires a received hit rather than a Basic ATK', () => {
  const idle = scene([1107], { cone: '23002', target: null })
  close(idle.cast('basic').damage, 450)
  const struck = scene([1107], { cone: '23002' })
  close(reactions(struck.play(), 1107)[0].damage, 450 * 1.6 * 1.54)
})
// https://hsr.keqingmains.com/march-7th/
test('March only counters hits on a shield, at most twice per turn. E4 adds damage based on DEF', () => {
  assert.equal(reactions(scene([1001]).play(), 1001).length, 0)
  for (const rank of [0, 4]) {
    const { play, cast } = scene([1001], { cycles: 4, rank })
    cast('skill')
    const f = reactions(play(), 1001)
    assert.equal(f.length, rank ? 3 : 2)
    for (const e of f) close(e.damage, 450 + (rank ? 270 : 0))
  }
  const ally = scene([1304, 1001])
  assert.equal(reactions(ally.play(), 1001).length, 1)
})
test('Conditional Freeze damage happens on the skipped enemy turn with a 50% advance', () => {
  const { play, cast } = scene([1001], { count: 3, ignoreConditions: false })
  close(cast('ult').damage, 450 * 1.5 * 3)
  const events = play()
  const all = events.filter((t) => t.action === 'enemy')
  const enemy = all.filter((t) => !t.position)
  const frozen = all.filter((t) => t.frozen)
  assert.deepEqual(frozen.map((t) => t.position ?? 0).sort(), [0, 1, 2])
  assert.ok(frozen.every((t) => t.av === 100 && t.incoming === undefined))
  assert.deepEqual(
    all.filter((t) => t.incoming).map((t) => t.av),
    [150],
  )
  assert.deepEqual(
    enemy.map((e) => e.av),
    [100, 150],
  )
  assert.equal(enemy[0].incoming, undefined)
  assert.ok(enemy[1].incoming)
  close(events.find((t) => t.action === 'custom').damage, 450 * 0.6 * 3)
})
// https://www.prydwen.gg/star-rail/characters/yunli/
test('Yunli pays 120 from a 240 pool, Parry converts a received hit into just one Cull', () => {
  const { play, state, cast, ctx, stats } = scene([1221], {
    count: 3,
    energy: 1,
    policy: { ultMode: 'asap' },
  })
  const base = ctx.members[0].panel._base.atk
  assert.equal(ultReady(state, ctx, 0), true)
  const q = cast('ult')
  close(state.units[0].energy, 125)
  close(q.damage, 0)
  assert.equal(ultReady(state, ctx, 0), false)
  const f = reactions(play(), 1221)
  assert.equal(f.length, 1)
  close(stats().atk, 1000 + base * 0.3)
  close(f[0].damage, (1000 + base * 0.3) * 0.45 * (2.2 + 2 * 1.1 + 0.72 * 6))
  assert.equal(f[0].hits[0].type, 'ult')
  assert.equal(f[0].hits.at(-1).factors.rolls, 6)
})
test('Yunli immediately counters a hit without Parry and restores 15 + 5 energy', () => {
  const { play, state, stats } = scene([1221])
  const [f] = reactions(play(), 1221)
  close(f.damage, stats().atk * 0.45 * 1.2)
  close(state.units[0].energy, 20)
})
test('Parry without a hit expires to Slash once, then Cull. Firedance is not a passive damage bonus', () => {
  const { state, play, stats } = scene([1221], {
    energy: 1,
    target: null,
    cycles: 2,
    cone: '23030',
    policy: { ultMode: 'asap' },
  })
  const f = reactions(play(), 1221)
  assert.deepEqual(
    f.map((t) => t.av),
    [100, 200],
  )
  close(f[0].damage, stats().atk * 2.2 * 0.45 * 1.36)
  close(f[1].damage, stats().atk * (2.2 + 6 * 0.72) * 0.45 * 1.72)
  assert.ok(state.units[0].energy < 120)
  const unbuffed = scene([1221], { cone: '23030' })
  close(reactions(unbuffed.play(), 1221)[0].damage, unbuffed.stats().atk * 1.2 * 0.45)
})

test('Yunli opening and missed Parry sample one primary from the entire line, with a repeatable neighbourhood', () => {
  for (const opening of [false, true]) {
    const target = (sample) => {
      const { play, cast } = scene([1221], { techniques: opening, count: 5, target: null, sample, energy: 1 })
      if (!opening) cast('ult')
      const f = reactions(play(), 1221)[0]
      const [main, splash] = f.hits
      const line = [3, 1, 0, 2, 4]
      const neighbours = line.filter((_, j) => Math.abs(j - line.indexOf(main.position)) === 1)
      assert.deepEqual((splash.positions ?? [splash.position]).slice().sort(), neighbours.sort())
      assert.equal(f.focus ?? 0, main.position)
      return main.position
    }
    const draws = Array.from({ length: 50 }, (_, i) => target(i))
    assert.deepEqual(new Set(draws), new Set([0, 1, 2, 3, 4]))
    assert.deepEqual(
      draws,
      draws.map((_, i) => target(i)),
    )
  }
})
test('E6 Yunli triggers Cull on an active enemy ability without an incoming hit. An allied turn instead gives Slash', () => {
  for (const enemyFirst of [false, true]) {
    const { state, play, cast } = scene([1221], {
      target: null,
      energy: 1,
      rank: 6,
      speed: enemyFirst ? 10 : 110,
      enemySpd: enemyFirst ? 100 : 10,
    })
    cast('ult')
    const f = reactions(play(), 1221)
    assert.equal(f.length, 1)
    assert.equal(f[0].skillName, enemyFirst ? 'Интуиция · истребление' : 'Интуиция · рассечение')
    if (enemyFirst) {
      assert.equal(f[0].hits.at(-1).factors.rolls, 9)
      close(state.units[0].energy, 135)
    }
  }
})
test('The actual attacker stays the primary target even in a sampled Yunli counter', () => {
  for (let sample = 0; sample < 12; sample++) {
    const { play } = scene([1221], { count: 5, sample })
    const [event] = reactions(play(), 1221)
    assert.equal(event.hits[0].position, 0)
    assert.deepEqual(event.hits[1].positions, [1, 2])
  }
})
