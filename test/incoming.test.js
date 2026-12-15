import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import { advance, buildContext, initialState, logToArray, startBattle } from '../vendor/engine2/sim.js'
import { presets } from '../server/catalog.js'
import { run } from '../server/model.js'

const all = { target: 'all', hpLoss: 0.1, energy: 10 }
const first = { ...all, target: 'first' }
function scene(ids, incoming, cycles = 1, extra = {}) {
  const ctx = buildContext(
    DATA,
    {
      team: ids.map((id) => ({
        charId: String(id),
        level: 80,
        eidolon: 0,
        lightcone: null,
        relics: null,
        statOverrides: {
          hp: 5000,
          def: 2000,
          atk: 1000,
          spd: 10,
          critRate: 0,
          critDmg: 0,
          elementDmg: 0,
          energyRegen: 0.2,
        },
        policy: { mode: 'basicOnly', ultMode: 'off' },
      })),
      enemy: {
        level: 80,
        spd: 100,
        count: 3,
        res: { Wind: 0, Imaginary: 0 },
        weak: [],
        allowBreak: false,
        incoming,
        ...extra,
      },
      options: { techniques: false, ignoreConditions: true },
      battle: { cycles, startSP: 3, startEnergyPct: 0, maxSP: 5 },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  const play = () => {
    advance(state, ctx)
    return logToArray(state.log)
  }
  return { state, ctx, play }
}
test('Enemy attacks require explicit opt-in and a turn without control or a permanent break', () => {
  for (const { state, play } of [scene([1205]), scene([1205], first, 1, { alwaysBroken: true })]) {
    assert.equal(play()[0].incoming, undefined)
    assert.equal(state.units[0].energy, 0)
    assert.equal(state.custom[1205].charge, 0)
  }
  const { state, play } = scene([1205], first)
  state.shared.breakControl = {
    owner: 0,
    hit: {
      element: 'Ice',
      scaling: 'breakStatus',
      dmgType: 'break',
      target: 'single',
      base: 100,
      breakEffect: 0,
    },
    name: 'Заморозка',
    stacks: 1,
  }
  const turns = play().filter((e) => e.action === 'enemy')
  assert.deepEqual(
    turns.map((e) => e.av),
    [100, 150],
  )
  assert.equal(turns[0].incoming, undefined)
  assert.equal(turns[1].incoming.length, 1)
})
test('One hit per enemy turn, not per body, respects target, ERR and alternate resources', () => {
  const { state, play } = scene([1205, 1308, 1102], all)
  const e = play().find((t) => t.action === 'enemy')
  assert.deepEqual(
    e.incoming.map((r) => r.charId),
    ['1205', '1308', '1102'],
  )
  assert.deepEqual(e.incoming[0], {
    charId: '1205',
    maxHp: 5000,
    hpBefore: 1,
    hpAfter: 0.9,
    energyBefore: 0,
    energyAfter: 12,
    energyAfterReactions: 12,
    regeneration: { base: 10, generated: 12, credited: 12, overflow: 0 },
  })
  assert.deepEqual(
    state.units.map((t) => t.energy),
    [12, 5, 12],
  ) // Acheron starts with five Slashed Dreams
  assert.equal(e.incoming[1].energyBefore, e.incoming[1].energyAfter)
  assert.equal(state.custom[1205].charge, 1)
  const one = scene([1102, 1205], first)
  assert.equal(one.play().at(-1).incoming.length, 1)
  assert.equal(one.state.custom[1205].charge, 0)
})
test('HP floors at 1. Charge requires actual HP loss, then Blade counters exactly once', () => {
  const floor = scene([1205], { ...first, hpLoss: 1 }, 3)
  floor.play()
  assert.equal(floor.state.custom[1205].hpRatio, 1 / 5000)
  assert.equal(floor.state.custom[1205].charge, 1)
  const { state, play } = scene([1205], first, 5)
  assert.deepEqual(
    play().map((e) => [e.av, e.action]),
    [
      [100, 'enemy'],
      [200, 'enemy'],
      [300, 'enemy'],
      [400, 'enemy'],
      [500, 'enemy'],
      [500, 'F'],
    ],
  )
  assert.ok(Math.abs(state.custom[1205].hpRatio - 0.8) < 1e-8)
  assert.equal(state.custom[1205].charge, 0)
})
// https://www.prydwen.gg/star-rail/characters/aventurine/
test('Fortified Wager gains 1 per ally +1 for Aventurine, even at zero loss', () => {
  const { state, play } = scene([1304, 1205, 1102], { ...all, hpLoss: 0, energy: 0 }, 2)
  const events = play()
  assert.deepEqual(
    events.map((e) => e.action),
    ['enemy', 'enemy', 'F'],
  )
  assert.equal(state.custom[1304].bet, 1)
  assert.equal(state.custom[1205].charge, 0)
  assert.equal(events[2].damage, 1575) // 7 x 25% x 2000 DEF x .5 x .9
})
test('Public profile validates hit parameters and includes debuggable incoming events', () => {
  const p = structuredClone(presets[0].profile)
  p.enemy.incoming = structuredClone(first)
  p.enemy.mode = 'locked'
  p.battle.cycles = 1
  const r = run(p)
  assert.ok(r.timeline.some((e) => e.incoming?.[0].charId === p.team[0].charId))
  assert.ok(r.warnings.some((w) => w.includes('попадание')))
  p.enemy.incoming.hpLoss = 1.1
  assert.throws(() => run(p), /incoming.hpLoss/)
  p.enemy.incoming = { ...first, energy: -1 }
  assert.throws(() => run(p), /incoming.energy/)
})
