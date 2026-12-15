import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beamSearch, runGreedy } from '../vendor/engine2/search.js'
import { buildContext } from '../vendor/engine2/sim.js'
import { DATA } from '../vendor/engine2/index.js'

function context(choices) {
  const actions = (api) => (api.unit.turns === 1 ? choices : [{ code: 'A', slot: 'basic' }])
  return buildContext(
    DATA,
    {
      team: [
        {
          charId: '1105',
          level: 80,
          eidolon: 0,
          statOverrides: { spd: 140, atk: 1000 },
          policy: { mode: 'auto', ultMode: 'off' },
        },
      ],
      enemy: { level: 80, spd: 30, allowBreak: false, weak: [], res: { Physical: 0 } },
      battle: { cycles: 1, startSP: 3, maxSP: 5, startEnergyPct: 0 },
      options: { critMode: 'never', techniques: false },
    },
    { 1105: { hooks: { actions } } },
  )
}
const boost = (value) => ({
  code: 'wait',
  run(api) {
    api.addBuff({ key: 'test', stat: 'atkPct', value })
  },
})
test('beam keeps equally expensive branches with the same buff count and different buff strength', () => {
  const ctx = context([boost(0.01), boost(0.9)])
  const greedy = runGreedy(ctx)
  const r = beamSearch(ctx, 4)
  const best = runGreedy(context([boost(0.9)]))
  assert.ok(best.dmg > greedy.dmg)
  assert.equal(r.best.dmg, best.dmg)
  assert.equal(r.finishedCount, 2)
})
test('beam collapses identical futures and preserves the first result on a tie', () => {
  const ctx = context([boost(0.1), boost(0.1), boost(0.1)])
  const r = beamSearch(ctx, 4)
  assert.equal(r.best.dmg, runGreedy(ctx).dmg)
  assert.equal(r.finishedCount, 1)
})
