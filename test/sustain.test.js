import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import {
  buildContext,
  castSkill,
  combatStats,
  initialState,
  startBattle,
  advance,
  logToArray,
  applyDecision,
  hookApi,
} from '../vendor/engine2/sim.js'
import { consumeHp } from '../vendor/engine2/health.js'
import { run } from '../server/model.js'
import { presets } from '../server/catalog.js'
function setup(
  id,
  { eidolon = 0, cone = null, other = 1102, options = {}, extra = {}, incoming, battle = {}, n = 1 } = {},
) {
  const team = [id, other].map((charId, i) => ({
    charId: String(charId),
    level: 80,
    lightcone: i === 0 && cone ? { id: cone, superimposition: 1 } : null,
    eidolon: i === 0 ? eidolon : 0,
    relics: null,
    statOverrides: {
      atk: 1000,
      hp: 5000,
      def: 2000,
      elementDmg: 0,
      critRate: 0,
      critDmg: 0,
      energyRegen: 0,
      spd: i === 0 ? 90 : 120,
      ...(i === 0 ? extra : {}),
    },
    policy: { mode: 'basicOnly', ultMode: 'off' },
  }))
  const ctx = buildContext(
    DATA,
    {
      team,
      battle: { cycles: 3, startSP: 5, startEnergyPct: 0, maxSP: 5, ...battle },
      options: { ignoreConditions: true, techniques: false, ...options },
      enemy: {
        count: n,
        weak: [],
        level: 80,
        res: { Physical: 0, Imaginary: 0, Ice: 0, Quantum: 0 },
        allowBreak: false,
        spd: 100,
        incoming,
      },
    },
    OVERRIDES,
  )
  const st = startBattle(initialState(ctx), ctx)
  return {
    st,
    ctx,
    stats: (i = 0) => combatStats(st, ctx, i),
    hp: (i = 1) => (st.custom[team[i].charId].hpRatio ?? 1) * combatStats(st, ctx, i).hp,
    cast: (slot, i = 0) => castSkill(st, ctx, i, ctx.members[i].skills[slot], slot),
    lose: (ratio, i = 1) => consumeHp(hookApi(st, ctx, i), i, ratio),
    turn: () => {
      advance(st, ctx)
      if (st.pending) applyDecision(st, ctx, st.pending.options[0])
    },
  }
}
const close = (v, w) => assert.ok(Math.abs(v - w) < 0.055, v + ' != ' + w)
const all = { target: 'all', hpLoss: 0.2, energy: 0 }
// https://www.prydwen.gg/star-rail/characters/huohuo/
test('Huohuo enhanced Skill level 10 heals 24% + 640 and 19.2% + 512', () => {
  const { lose, cast, hp } = setup(1217)
  lose(0.6)
  lose(0.6, 0)
  cast('skill')
  close(hp(), 2000 + 1840)
  close(hp(0), 2000 + 1472)
})
test('Huohuo talent heals the actor, lowest-HP ally and those still at 50% or less', () => {
  const { lose, turn, hp } = setup(1217)
  lose(0.25)
  lose(0.8, 0)
  turn()
  close(hp(), 3750 + 345)
  close(hp(0), 1000 + 345 * 2)
})
test('Night of Fright grants ATK only after healing the beneficiary', () => {
  const { stats, cast, ctx } = setup(1217, { cone: '23017', options: { ignoreConditions: false } })
  close(stats(1).atk, 1000)
  cast('skill')
  close(stats(1).atk, 1000 + 0.024 * ctx.members[1].panel._base.atk)
})
// https://hsr.keqingmains.com/q/gallagher-quickguide/
test('Gallagher converts up to 150 BE to healing and Besotted heals the attacker', () => {
  const { lose, cast, hp } = setup(1301, { extra: { breakEffect: 2 } })
  lose(0.8)
  cast('skill')
  close(hp(), 1000 + 1600 * 1.75)
  cast('ult')
  cast('basic', 1)
  close(hp(), 3800 + 640 * 1.75)
  lose(0.5)
  cast('enhancedBasic')
  close(hp(), 2420 + 640 * 1.75)
})
// https://www.prydwen.gg/star-rail/characters/natasha/
test('Natasha talent includes low HP check and independent three-turn HoT', () => {
  const { lose, hp, cast, turn } = setup(1105)
  lose(0.8)
  cast('skill')
  close(hp(), 1000 + (525 + 280) * 1.6)
  turn()
  close(hp(), 1000 + 805 * 1.6 + (360 + 192) * 1.1)
  turn()
  turn()
  turn()
  turn()
  close(hp(), 1000 + 805 * 1.6 + (360 + 192) * 1.1 * 3)
})
test('Natasha E6 scales the extra Physical segment on HP', () => {
  const { cast } = setup(1105, { eidolon: 6 })
  close(cast('basic').damage, (1100 + 2000) * 0.45)
})
// https://www.prydwen.gg/star-rail/characters/lynx/
test('Lynx HP bonus is flat based on the healer, with an extra HoT while Response is active', () => {
  const { cast, lose, hp, stats, turn } = setup(1110)
  lose(0.8)
  cast('skill')
  close(stats(1).hp, 5575)
  close(hp(), 1115 + 920)
  turn()
  close(hp(), 1115 + 920 + 276 + 345)
})
test('Lynx E4 adds flat ATK and gains energy only when the selected ally is hit', () => {
  const { cast, stats, st, turn } = setup(1110, { eidolon: 4, incoming: all })
  cast('skill')
  close(stats(1).atk, 1150)
  turn()
  turn()
  close(st.units[0].energy, 30 + 2 + 20)
})
// https://www.prydwen.gg/star-rail/characters/luocha/
test('Luocha deploys a field on the second flower and heals the attacker plus other allies', () => {
  const { cast, lose, hp, stats } = setup(1203, { eidolon: 1 })
  cast('skill')
  cast('ult')
  lose(0.4)
  lose(0.4, 0)
  const atk = stats().atk
  assert.ok(atk > 1000)
  cast('basic', 1)
  close(hp(), 3000 + atk * 0.18 + 240)
  close(hp(0), 3000 + atk * 0.07 + 93)
})
test('Luocha emergency heal has a two-turn cooldown and costs no SP', () => {
  const { cast, lose, hp, st } = setup(1203)
  lose(0.6)
  cast('basic', 1)
  close(hp(), 2000 + 1400)
  lose(0.4)
  cast('basic', 1)
  close(hp(), 1400)
  assert.equal(st.sp, 5)
})
// https://www.prydwen.gg/star-rail/characters/bailu/
test('Bailu invigorates all allies, then each hit restores 5.4% + 144 once per character', () => {
  const { cast, hp, turn, lose } = setup(1211, { incoming: all })
  lose(0.5)
  lose(0.5, 0)
  cast('ult')
  close(hp(), 2500 + 1035)
  turn()
  turn()
  close(hp(), 3535 - 1000 + 414)
  close(hp(0), 3535 - 1000 + 414)
})
// https://hsr.keqingmains.com/fu-xuan/
test('Fu Xuan refreshes the matrix, never compounds HP, and gains an extra 20 energy on refresh', () => {
  const { cast, st, stats, hp, lose } = setup(1208)
  cast('skill')
  close(stats(1).critRate, 0.12)
  close(stats(0).hp, 5300)
  close(stats(1).hp, 5300)
  close(st.units[0].energy, 30)
  cast('skill')
  close(stats(0).hp, 5300)
  close(st.units[0].energy, 80)
  lose(0.3)
  close(cast('ult').damage, 5300 * 0.45)
  close(hp(), 5300 * 0.7 + 5300 * 0.05 + 133)
})
test('Fu Xuan reverses self damage below 50% and E1 Crit DMG is team-wide', () => {
  const { lose, cast, hp, stats } = setup(1208, { eidolon: 1 })
  cast('skill')
  close(stats(1).critDmg, 0.3)
  lose(0.6, 0)
  cast('basic', 1)
  close(hp(0), 5300 * (0.4 + 0.6 * 0.9))
  lose(0.5, 0)
  cast('basic', 1)
  close(hp(0), 5300 * 0.44)
})
// https://www.prydwen.gg/star-rail/characters/gepard/
test('Gepard converts DEF to ATK and March gets access to counters via his shield', () => {
  const { cast, stats, st, turn } = setup(1104, { other: 1001, incoming: all })
  close(stats().atk, 1700)
  close(cast('skill').damage, 1700 * 2 * 0.45)
  cast('ult')
  turn()
  turn()
  assert.equal(logToArray(st.log).filter((e) => e.action === 'F').length, 1)
})
test('Report separates healing from damage, overheal from actual restoration and HP from turn resources', () => {
  const p = structuredClone(presets[0].profile)
  p.enemy.incoming = all
  const r = run(p)
  const huo = r.byMember.find((m) => m.charId === '1217')
  assert.ok(huo.healing > huo.restored && huo.restored > 0)
  for (const t of r.byMember) assert.ok(t.hpRatio > 0 && t.hpRatio <= 1)
  assert.ok(Math.abs(r.total - r.byMember.reduce((n, m) => n + m.damage, 0)) < 0.3)
})
