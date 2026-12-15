import { test } from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { inflict, cleanse } from '../vendor/engine2/enemy-effects.js'
import { applyEnemyDot } from '../vendor/engine2/enemy-dots.js'
import { applyLoss, damagePlan } from '../vendor/engine2/incoming.js'

function fighter(id, effectRes = 0, config = {}) {
  const f = setup([id], {
    enemy: { level: 80, attacks: 'auto', attackId: 2013010, spd: 150 },
    stats: [{ hp: 5000, def: 1000, effectRes, energyRegen: 0, spd: 60 }],
    ...config,
  })
  const a = hookApi(f.st, f.ctx, 0)
  const affect = (kind, extra = {}) =>
    inflict(
      a,
      { position: 0, strength: 500, effect: { kind, chance: 1, amount: 0.1, scale: 1, ...extra } },
      true,
    )[0]
  return { ...f, a, affect }
}
test('character control resistance is separate from effect RES and applied before clamping', () => {
  for (const id of [1013, 1107, 1109, 1110, 1213, 1217, 1203]) {
    for (const res of [0, 0.5]) {
      const { affect } = fighter(id, res)
      const chance = 1.24 * (id === 1203 ? 0.3 : 0.65) * (1 - res)
      for (const kind of ['freeze', 'stun', 'imprisonment', 'sleep', 'strong'])
        close(affect(kind).chance, chance)
      close(affect('defDown').chance, Math.min(1, 1.24 * (1 - res)))
      close(affect('burn').chance, Math.min(1, 1.24 * (1 - res)))
    }
  }
  const f = fighter(1404)
  f.a.custom.vendetta = true
  assert.equal(f.affect('freeze').blocked, '1404')
  assert.equal(f.affect('burn').success, true)
})
test('Yukong rejects one debuff, including DoT. Action delay does not consume this immunity. Two personal turns recharge it', () => {
  const { a, affect } = fighter(1207)
  assert.ok(affect('delay', { delay: 0.1 }).success)
  assert.equal(affect('defDown').blocked, '1207')
  assert.equal(affect('defDown').success, true)
  a.unit.turns++
  assert.ok(affect('shock').success)
  a.unit.turns++
  assert.equal(applyEnemyDot(a, 'windShear').blocked, '1207')
  assert.equal(a.custom.windShear, undefined)
  assert.equal(applyEnemyDot(a, 'windShear').success, true)
})
test('a Lynx E2 guard prevents one application on its beneficiary, not every debuff in that action', () => {
  const { a, affect } = fighter(1105)
  a.addBuff({ key: 'lynx:e2guard', stat: 'test', value: 1, duration: 2 })
  assert.equal(affect('freeze').blocked, '1110')
  assert.equal(a.getBuff('lynx:e2guard'), null)
  assert.equal(affect('defDown').success, true)
  assert.equal(cleanse(a), 'defDown')
})
test('Arlan resists DoT application and nullifies only the first attack at low starting HP, keeping hit energy', () => {
  for (const hp of [0.5, 0.51]) {
    const { a, affect, st, ctx } = fighter(1008, 0, { startHpPct: [hp] })
    close(affect('bleed').chance, 0.62)
    cleanse(a)
    close(applyEnemyDot(a, 'samBurn').chance, 0.792)
    cleanse(a)
    const [tick] = damagePlan(a, [0], { dot: true, level: 80, rawDamage: 500, energy: 0 })
    close(tick.damage.taken, 250)
    advance(st, ctx)
    const [first, second] = logToArray(st.log)
      .filter((e) => e.incoming)
      .map((e) => e.incoming[0])
    close(first.regeneration.credited, 5)
    close(first.damage.taken, hp === 0.5 ? 0 : 414.240588)
    close(second.damage.taken, 414.240588)
  }
})
test('Longevous Disciple procs on a shielded direct hit but not an indirect transfer or a DoT', () => {
  const { a } = fighter(1208)
  a.member.cavern = '113'
  applyLoss(a, { ratio: 0.01, index: 0, indirect: true }, false)
  assert.equal(a.getBuff('longevous'), null)
  applyLoss(a, { ratio: 0.01, index: 0 }, false)
  assert.equal(a.getBuff('longevous'), null)
  applyLoss(a, { ratio: 0, index: 0 }, true)
  assert.equal(a.getBuff('longevous').stacks, 1)
})

test('LastAdded dispels the newest live debuff across buffs, DoTs and control, skipping expired entries', () => {
  const { a, affect } = fighter(1105)
  affect('freeze')
  affect('defDown')
  affect('burn')
  affect('slow')
  a.removeBuff('incoming:slow')
  assert.equal(cleanse(a, true), 'burn')
  assert.equal(cleanse(a, true), 'defDown')
  affect('shock')
  applyEnemyDot(a, 'samBurn')
  assert.equal(cleanse(a, true), 'samBurn')
  assert.equal(cleanse(a, true), 'shock')
  assert.equal(cleanse(a, true), 'freeze')
  assert.equal(cleanse(a, true), undefined)
})
test('before-attack reactions run on the direct target before defense is read, never on redistributed damage', () => {
  const f = fighter(1105)
  f.affect('defDown', { amount: 0.4, turns: 2 })
  const before = f.a.stats().def
  const calls = []
  const m = f.ctx.members[0]
  // Do not modify the shared character definition.
  m.hooks = {
    ...m.hooks,
    onBeforeEnemyAttack(api) {
      calls.push([api.attacker, api.entry.action, cleanse(api, true)])
    },
  }
  advance(f.st, f.ctx)
  assert.deepEqual(calls, [
    [0, 'enemy', 'defDown'],
    [0, 'enemy', 'fatigue'],
  ])
  assert.ok(before < 1000)
  close(logToArray(f.st.log).find((e) => e.incoming).incoming[0].damage.defense, 0.5)
  const party = setup([1105, 1208], {
    enemy: { spd: 125, incoming: { target: 'first', rawDamage: 1000, energy: 10 } },
    options: { techniques: true },
  })
  const fu = party.ctx.members[1]
  fu.hooks = {
    ...fu.hooks,
    onBeforeEnemyAttack() {
      assert.fail('Matrix is not a direct hit')
    },
  }
  advance(party.st, party.ctx)
  assert.ok(logToArray(party.st.log).find((e) => e.incoming).incoming[1].indirect)
})
