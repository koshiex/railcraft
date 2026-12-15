import test from 'node:test'
import assert from 'node:assert/strict'
import { DATA, defaultMember, OVERRIDES } from '../vendor/engine2/index.js'
import {
  buildContext,
  initialState,
  startBattle,
  castSkill,
  advance,
  logToArray,
} from '../vendor/engine2/sim.js'
import { countDebuffs } from '../vendor/engine2/equipment.js'

// Durations and action delay: Prydwen /elements, KQM speed guide.
// Status damage: HSR Wiki Toughness and HSR_Nous docs/01_formula.md §break_effects.
const close = (a, b, tol = 0.11) => assert.ok(Math.abs(a - b) < tol, a + ' != ' + b)
function setup(el, { be = 0, elite = true, hp = 1e7, plusKafka = false } = {}) {
  const actor = {
    ...defaultMember('1105'),
    lightcone: null,
    relics: null,
    statOverrides: { critRate: 1, critDmg: 10, breakEffect: be, spd: 25 },
  }
  const actorRules = {
    patchKit(ch) {
      ch.element = el
      ch.traces = []
      ch.eidolons = []
      ch.skills = [
        { slot: 'basic', id: 'test', toughness: { main: 30 }, hits: [{ target: 'single', multiplier: 1 }] },
      ]
      return ch
    },
  }
  const team = [actor]
  if (plusKafka)
    team.push({ ...defaultMember('1005'), lightcone: null, relics: null, statOverrides: { spd: 25 } })
  const ctx = buildContext(
    DATA,
    {
      team,
      battle: { cycles: 4 },
      enemy: { toughness: 30, level: 80, weak: [el], maxHp: hp, elite, res: { [el]: 0 }, spd: 100 },
    },
    { ...OVERRIDES, 1105: actorRules },
  )
  const st = startBattle(initialState(ctx), ctx)
  const hit = () => castSkill(st, ctx, 0, ctx.members[0].skills.basic, 'A')
  const entry = hit()
  const ticks = () => {
    advance(st, ctx)
    return logToArray(st.log).filter((x) => x.action === 'DoT' || x.action === 'breakStatus')
  }
  return { st, ctx, hit, ticks, entry }
}
const base = 3767.5533
for (const [el, coefficient, elite] of [
  ['Fire', 1, true],
  ['Thunder', 2, true],
  ['Wind', 3, true],
  ['Wind', 1, false],
  ['Physical', 1.5, true],
]) {
  test(
    el +
      ' • ' +
      (elite ? 'elite' : 'normal') +
      ' break DoT lasts two turns, no crit, second tick after recovery',
    () => {
      const { ticks, st } = setup(el, { be: 1, elite })
      assert.equal(countDebuffs(st), 1)
      const rows = ticks()
      assert.deepEqual(
        rows.map((e) => e.av),
        [125, 225],
      )
      close(rows[0].damage, base * coefficient)
      close(rows[1].damage, base * coefficient * 0.9)
      assert.equal(st.enemy.dots.length, 0)
    },
  )
}
test('Bleed • HP ceiling is applied before BE, resistance and defense', () => {
  for (const [elite, ratio] of [
    [true, 0.07],
    [false, 0.16],
  ]) {
    const rows = setup('Physical', { elite, hp: 10000, be: 0.5 }).ticks()
    close(rows[0].damage, 10000 * ratio * 1.5 * 0.5)
  }
})
test('Entanglement • 20% × (1+BE) delay, capped 5 stacks, one tick', () => {
  for (const n of [0, 1, 5, 9]) {
    const b = setup('Quantum', { be: 0.5 })
    for (let j = 0; j < n; j++) b.hit()
    close(b.st.enemy.nextAv, 155)
    const rows = b.ticks()
    assert.deepEqual(
      rows.map((e) => e.av),
      [155],
    )
    close(rows[0].damage, 0.6 * base * 0.75 * 1.5 * Math.min(1 + n, 5) * 0.5)
  }
})
test('Imprisonment • delay 30% × (1+BE) and 10% slow for one turn', () => {
  const b = setup('Imaginary', { be: 1 })
  close(b.st.enemy.spdCur, 90)
  close(b.st.enemy.nextAv, 185 / 0.9)
  assert.equal(countDebuffs(b.st), 1)
  assert.deepEqual(b.ticks(), [])
  close(b.st.enemy.spdCur, 100)
})
test('Freeze • one tick and next action advanced 50%', () => {
  const b = setup('Ice')
  const rows = b.ticks()
  assert.equal(rows.length, 1)
  close(rows[0].damage, base * 0.5)
  assert.deepEqual(
    logToArray(b.st.log)
      .filter((x) => x.action === 'enemy')
      .map((e) => e.av),
    [125, 175, 275, 375],
  )
})
test('Kafka may detonate a separate break Shock without consuming its duration', () => {
  const b = setup('Thunder', { plusKafka: true })
  const e = castSkill(b.st, b.ctx, 1, b.ctx.members[1].skills.skill, 'E')
  const tick = e.hits.find((h) => h.type === 'dot')
  assert.ok(tick)
  close(tick.dmg, base * b.ctx.members[1].skills.skill.params[1])
  assert.equal(b.st.enemy.dots[0].remaining, 2)
})
