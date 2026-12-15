import assert from 'node:assert/strict'
import { test } from 'node:test'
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
} from '../vendor/engine2/sim.js'

// Enhanced versions. See https://www.prydwen.gg/star-rail/characters/blade/
// and https://hsr.keqingmains.com/e/jingliu/ . Arithmetic is independent of the
// engine. At equal levels, unbroken with zero RES, one HP multiplier is 2250.
const hp = 5000
const base = hp * 0.5 * 0.9
const close = (v, expected) => assert.ok(Math.abs(v - expected) < 0.055, v + ' vs ' + expected)

function scene(ids, overrides = {}, cfg = {}) {
  const config = {
    team: ids.map((id, i) => ({
      charId: String(id),
      level: 80,
      eidolon: 0,
      lightcone: null,
      relics: null,
      statOverrides: { hp, atk: 100, spd: 100, critRate: 0, critDmg: 0.5 },
      policy: { mode: 'skillFirst', ultMode: 'off' },
      ...(i === 0 ? overrides : {}),
    })),
    enemy: {
      level: 80,
      count: cfg.targets ?? 1,
      weak: [],
      allowBreak: false,
      spd: cfg.enemySpd ?? 70,
      res: { Ice: 0, Wind: 0 },
    },
    battle: { cycles: 8, startSP: 5, startEnergyPct: 0, maxSP: 5, ...cfg.battle },
    options: { ignoreConditions: true, techniques: false, ...cfg.options },
  }
  const ctx = buildContext(DATA, config, OVERRIDES)
  const state = startBattle(initialState(ctx), ctx)
  const cast = (slot, i = 0) => castSkill(state, ctx, i, ctx.members[i].skills[slot], slot)
  const actions = (n) => {
    for (let i = 0; i < n; i++) {
      advance(state, ctx)
      assert.ok(state.pending)
      applyDecision(state, ctx, state.pending.options[0])
    }
    return logToArray(state.log).filter((h) => h.charId === String(ids[0]))
  }
  return { ctx, state, actions, cast, stats: (j = 0) => combatStats(state, ctx, j) }
}

test('Blade spends one SP for four enhanced Basics, with no invented enemy hits', () => {
  for (const enemySpd of [10, 250]) {
    const { actions, state } = scene([1205], {}, { enemySpd })
    const hits = actions(7)
    assert.equal(state.units[0].rot, 'E A+ A+ A+ A+ F E A+')
    assert.deepEqual(
      hits.map((h) => h.av),
      [100, 100, 200, 300, 400, 400, 500, 500],
    )
    assert.equal(state.sp, 3)
    close(hits[1].damage, base * 1.3 * 1.4)
    close(hits[5].damage, base * 1.3 * 1.6)
    close(state.custom[1205].hpRatio, 0.2) // 1 − .3 − .4 + .25 × 1.2 − .3 − .1
  }
})

test('Blade HP-only Basic respects policy, trace levels and technique choice', () => {
  const { actions } = scene([1205], { policy: { mode: 'basicOnly', ultMode: 'off' } })
  close(actions(1)[0].damage, base * 0.5)
  const { cast, state } = scene(
    [1205],
    { skillLevels: { basic: 1, skill: 1, ult: 1 } },
    { options: { techniques: true }, targets: 3 },
  )
  close(logToArray(state.log)[0].damage, base * 0.4 * 3)
  close(state.custom[1205].hpRatio, 0.8)
  cast('skill')
  close(cast('enhancedBasic').damage, base * (0.65 + 0.26 * 2) * 1.12)
})

test('Blade Ultimate uses actual loss, consumes HP only above 50% and retains half the capped loss', () => {
  const { cast, state } = scene([1205], {}, { targets: 3 })
  const expected = base * (1.5 + 1.2 * 0.5 + 2 * (0.6 + 0.6 * 0.5))
  close(cast('ult').damage, expected)
  close(state.custom[1205].tally, hp * 0.25)
  close(cast('ult').damage, base * (1.5 + 1.2 * 0.25 + 2 * (0.6 + 0.6 * 0.25)))
  close(state.custom[1205].tally, hp * 0.125)
  assert.equal(state.custom[1205].charge, 1)
  close(state.custom[1205].hpRatio, 0.5)
  cast('skill')
  cast('enhancedBasic')
  // The next 30% and 10% costs bring the tally to 52.5%. Setting HP to 50% is not a heal.
  close(cast('ult').damage, base * (1.5 + 1.2 * 0.525 + 2 * (0.6 + 0.6 * 0.525)) * 1.4)
  assert.equal(state.custom[1205].charge, 3)
  close(state.custom[1205].hpRatio, 0.5)
})

test('Blade E1 adds the running tally only against the primary target, E2 only buffs Hellscape', () => {
  const { cast, stats } = scene([1205], { eidolon: 2 }, { targets: 3 })
  close(stats().critRate, 0)
  cast('skill')
  close(stats().critRate, 0.15)
  const factor = base * 1.4 * (1 + 0.15 * 0.5)
  close(cast('enhancedBasic').damage, factor * (1.3 + 0.52 * 2 + 1.5 * 0.4))
  close(cast('ult').damage, factor * (1.5 + 0.6 * 2 + (1.2 + 1.5 + 2 * 0.6) * 0.5))
})

test('Blade E4 tracks threshold crossings and E6 lowers the charge limit to four', () => {
  const { cast, stats, state } = scene([1205], { eidolon: 6 }, { options: { critMode: 'never' } })
  cast('skill')
  cast('enhancedBasic')
  cast('enhancedBasic')
  const max = stats().hp
  assert.ok(max > hp)
  close(stats().bag.hpPct - scene([1205]).stats().bag.hpPct, 0.2)
  cast('enhancedBasic')
  const fua = logToArray(state.log).at(-1)
  assert.equal(fua.action, 'F')
  close(fua.damage, max * (1.43 + 0.5) * (1 + 0.456 + 0.2) * 0.45)
  close(fua.energy, 115)
})

test('Blade signature and Longevous Disciple trigger on HP loss and expire separately', () => {
  const { stats, cast } = scene([1205], {
    lightcone: { id: '23009', level: 80, superimposition: 1 },
    relics: { set4: '113' },
  })
  close(stats().critRate, 0)
  close(cast('basic').damage, base * 0.5)
  cast('skill')
  close(stats().critRate, 0.08)
  close(cast('enhancedBasic').damage, base * 1.3 * (1 + 0.4 + 0.24) * (1 + 0.16 * 0.5))
  close(stats().critRate, 0.16)
  close(stats().elementDmg, 0.4)
})

test('Jingliu starts empty, enters with three stacks, advances once and exits after the third E+', () => {
  const { actions, state, stats } = scene([1212])
  const hits = actions(6)
  assert.equal(state.units[0].rot, 'E E E+ E+ E+ E')
  assert.deepEqual(
    hits.map((h) => h.av),
    [100, 200, 200, 300, 400, 500],
  )
  assert.deepEqual(
    hits.map((h) => h.energy),
    [35, 70, 108, 140, 140, 140],
  )
  close(hits[0].damage, base * 1.5)
  close(hits[2].damage, base * 1.5 * (1 + 0.5 * 0.5))
  close(stats().critRate, 0)
  assert.equal(state.sp, 2)
})

test('Jingliu technique grants one stack and 15 energy, and the Ultimate extends the last E+', () => {
  const { actions, state } = scene(
    [1212],
    { policy: { mode: 'skillFirst', ultMode: 'asap' } },
    { options: { techniques: true } },
  )
  close(state.units[0].energy, 15)
  const hits = actions(5).filter((h) => h.charId === '1212' && ['E', 'E+', 'Q'].includes(h.action))
  assert.equal(state.units[0].rot, 'E E+ E+ E+ Q E+')
  assert.equal(hits[4].av, hits[3].av)
  close(hits[4].damage, base * 1.8 * 1.2 * (1 + 0.5 * 0.5))
  close(hits[5].energy, 43)
})

test('Jingliu talent counts real drains for Moonlight, including other characters’ own skills', () => {
  const { cast, stats, state } = scene([1212, 1205, 1001, 1002], {}, { targets: 3 })
  cast('skill')
  cast('skill')
  close(stats().critDmg, 0.5)
  const expected = base * (1.5 + 0.75 * 2)
  close(cast('enhancedSkill').damage, expected * (1 + 0.5 * (0.5 + 0.44 * 3)))
  close(state.custom[1205].hpRatio, 0.95)
  cast('skill', 1)
  close(stats().critDmg, 0.5 + 0.44 * 4)
  close(cast('enhancedSkill').damage, expected * (1 + 0.5 * (0.5 + 0.44 * 5)))
  close(state.custom[1205].hpRatio, 0.6)
})

test('Jingliu gains one Syzygy per 20 actual HP losses, stops at 1 HP, Blade reacts with FUA', () => {
  const { cast, state } = scene([1212, 1205, 1001, 1002])
  cast('skill')
  cast('skill')
  for (let i = 0; i < 6; i++) cast('ult')
  assert.equal(state.custom[1212].losses, 18)
  assert.equal(state.units[1].counts.F, 1)
  cast('enhancedSkill')
  assert.equal(state.custom[1212].losses, 1)
  assert.equal(state.custom[1212].syzygy, 4)
  const duo = scene([1212, 1001])
  duo.cast('skill')
  duo.cast('skill')
  for (let i = 0; i < 22; i++) duo.cast('ult')
  close(duo.state.custom[1001].hpRatio * hp, 1)
  assert.equal(duo.state.custom[1212].losses, 0)
})

test('Jingliu signature gains one stack per ally and 4pc Scholar boosts only the next Skill', () => {
  for (const n of [0, 1, 3]) {
    const { cast } = scene(
      [1212, 1205, 1001, 1002].slice(0, n + 1),
      {
        lightcone: { id: '23014', level: 80, superimposition: 1 },
        relics: { set4: '122' },
      },
      { options: { critMode: 'never' } },
    )
    close(cast('skill').damage, base * 1.5 * 1.2)
    cast('skill')
    const def = n === 3 ? 2 / 1.88 : 1
    close(cast('ult').damage, base * 1.8 * (1 + 0.2 + 0.2 + 0.14 * n) * def)
    close(cast('enhancedSkill').damage, base * 1.5 * (1 + 0.2 + 0.25 + 0.14 * n) * def)
    close(cast('enhancedSkill').damage, base * 1.5 * (1 + 0.2 + 0.14 * n) * def)
  }
})

test('Jingliu E1 and E2 affect the main target and the next enhanced Skill as specified', () => {
  const { cast } = scene([1212], { eidolon: 2, skillLevels: { skill: 1, ult: 1, talent: 1 } }, { targets: 3 })
  cast('skill')
  cast('skill')
  const factor = base * (1 + 0.4 * (0.5 + 0.36))
  close(cast('ult').damage, factor * (0.9 + 0.45 * 2 + 0.8) * 1.2)
  close(cast('enhancedSkill').damage, factor * (0.75 + 0.375 * 2 + 0.8) * 1.8)
  close(cast('enhancedSkill').damage, factor * (0.75 + 0.375 * 2 + 0.8))
})

test('Jingliu E6 starts with five stacks, uses E4 Moonlight, E3/E5 levels and Ice penetration', () => {
  const { cast, state } = scene([1212, 1001], { eidolon: 6 })
  cast('skill')
  cast('skill')
  assert.equal(state.custom[1212].syzygy, 5)
  close(cast('enhancedSkill').damage, base * (1.65 + 0.8) * 1.3 * (1 + 0.52 * (0.5 + 0.36 + 0.484 + 0.2)))
})

test('Blade credits actual Talent healing to the Ultimate, never unspent HP at the one-HP floor', () => {
  const { actions, cast, state } = scene([1205])
  actions(5)
  close(state.custom[1205].hpRatio, 0.6)
  close(state.custom[1205].tally, hp * (0.7 + 0.3 * 0.25))
  close(cast('ult').damage, base * (1.5 + 1.2 * (0.775 + 0.1)))
  const empty = scene([1205])
  empty.cast('ult')
  empty.cast('skill')
  empty.cast('enhancedBasic')
  empty.cast('enhancedBasic')
  empty.cast('enhancedBasic')
  close(empty.state.custom[1205].hpRatio * hp, 1)
  assert.equal(empty.state.units[0].counts.F, undefined)
})

test('Blade opening technique defers to another selected attack and Signature never stays active', () => {
  const { cast, state } = scene(
    [1205, 1213],
    { lightcone: { id: '23009', level: 80, superimposition: 5 } },
    { options: { techniques: true, ignoreConditions: false } },
  )
  assert.equal(state.units[0].counts.T, undefined)
  close(state.custom[1205].hpRatio, 1)
  close(cast('ult').damage, base * 2.1 * 1.4)
  close(cast('ult').damage, base * (1.5 + 1.2 * 0.25))
})

test('Jingliu A6 only applies once after exceeding the four-stack cap', () => {
  const { cast } = scene([1212])
  cast('skill')
  cast('skill')
  cast('ult')
  cast('ult')
  const damage = base * 1.5 * (1 + 0.5 * 0.5)
  close(cast('enhancedSkill').damage, damage * (2 / 1.75))
  close(cast('enhancedSkill').damage, damage)
})

test('Jingliu conditional technique damage fires once on the first enemy turn and never when disabled', () => {
  for (const ignoreConditions of [true, false]) {
    const { actions } = scene(
      [1212],
      {},
      { enemySpd: 250, targets: 3, options: { techniques: true, ignoreConditions } },
    )
    const extra = actions(2).filter((e) => e.action === 'custom')
    assert.equal(extra.length, Number(!ignoreConditions))
    if (extra.length) {
      close(extra[0].damage, base * 0.8 * 3)
      assert.equal(extra[0].av, 40)
    }
  }
})

test('Besotted healing between Blade ultimates adds to the tally and reactivates his signature', () => {
  const { cast, state } = scene(
    [1205, 1301],
    { lightcone: { id: '23009', level: 80, superimposition: 5 } },
    { options: { techniques: true, ignoreConditions: false } },
  )
  close(cast('ult').damage, base * 2.1 * 1.4)
  const heal = 640 * (1 + 0.133 * 0.5) * 1.2
  close(state.custom[1205].tally, hp * 0.25 + heal * 0.25)
  close(state.custom[1205].hpRatio, 0.5 + heal / hp)
  close(cast('ult').damage, base * (1.5 + 1.2 * (0.25 + (heal * 1.25) / hp)) * 1.4)
})
