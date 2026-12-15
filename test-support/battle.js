import assert from 'node:assert/strict'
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

// Independent arithmetic. Equal levels, 1000 ATK, unbroken, no innate RES.
export const base = 1000 * 0.5 * 0.9
export const close = (actual, expected) =>
  assert.ok(
    Math.abs(actual - expected) < (Math.abs(expected) < 10 ? 1e-7 : 0.055),
    actual + ' vs ' + expected,
  )
export function setup(ids, cfg = {}) {
  const team = ids.map((id, i) => ({
    charId: String(id),
    level: 80,
    lightcone: null,
    relics: null,
    eidolon: 0,
    ...cfg.gear?.[i],
    statOverrides: { atk: 1000, spd: 100, critRate: 0, critDmg: 0.5, elementDmg: 0, ...cfg.stats?.[i] },
    policy: { mode: 'skillFirst', ultMode: 'off', ...cfg.policy?.[i] },
  }))
  const ctx = buildContext(
    DATA,
    {
      team,
      battle: {
        startHpPct: cfg.startHpPct,
        cycles: cfg.cycles ?? 4,
        startSP: cfg.sp ?? 5,
        startEnergyPct: cfg.start ?? 0,
        maxSP: 5,
      },
      options: { critMode: 'never', ignoreConditions: true, techniques: false, ...cfg.options },
      enemy: {
        level: 80,
        count: 1,
        weak: [],
        allowBreak: false,
        spd: 20,
        res: { Fire: 0, Ice: 0, Quantum: 0, Wind: 0, Physical: 0, Thunder: 0, Imaginary: 0 },
        ...cfg.enemy,
      },
    },
    OVERRIDES,
  )
  const st = startBattle(initialState(ctx), ctx)
  const cast = (slot, i = 0) => castSkill(st, ctx, i, ctx.members[i].skills[slot], slot)
  const stats = (i = 0) => combatStats(st, ctx, i)
  const logs = () => logToArray(st.log).filter((e) => e.charId)
  function act(code) {
    if (!st.pending) advance(st, ctx)
    assert.ok(st.pending)
    const move = st.pending.options.find((o) => !code || o.action.code === code)
    assert.ok(move, 'Unavailable choice ' + code)
    applyDecision(st, ctx, move)
    return logs().at(-1)
  }
  return { st, ctx, cast, stats, act, logs }
}
