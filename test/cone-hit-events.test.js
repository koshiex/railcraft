import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { inflict } from '../vendor/engine2/enemy-effects.js'
import { consumeHp } from '../vendor/engine2/health.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'

// EquipmemtAbility.json (4.7) 21038, 23009 and 23014 separate payment
// from damage in OnHPChange. A DoT is also not OnAfterBeingAttacked.
const cases = [
  { id: 23009, heroes: [1205], target: 0, key: 'unreachable', bonus: 0.24 },
  { id: 21038, heroes: [1205], target: 0, key: 'lc:flames', bonus: 0.25 },
  { id: 23014, heroes: [1212, 1102], target: 1, key: 'eclipse', bonus: 0.14 },
]
function scene({ id, heroes, target }, dot = false) {
  const f = setup(heroes, {
    stats: heroes.map((_, i) => ({ hp: 8000, def: 1000, effectRes: 0, spd: dot && i === target ? 200 : 90 })),
    options: { ignoreConditions: false },
    gear: [{ lightcone: { id: String(id), superimposition: 1, level: 80 } }],
    enemy: { spd: 100, incoming: { target: 'all', rawDamage: 4800, energy: 0 } },
  })
  const holder = hookApi(f.st, f.ctx, 0)
  const victim = hookApi(f.st, f.ctx, target)
  function play() {
    advance(f.st, f.ctx)
    return logToArray(f.st.log).find((e) => e.incoming)?.incoming[target].damage
  }
  return { holder, victim, play }
}
for (const item of cases) {
  const { id, key, target, bonus } = item
  test(id + ' ignores a burn that removes 30% HP', () => {
    const { holder, victim, play } = scene(item, true)
    const [applied] = inflict(
      victim,
      { position: 0, strength: 4800, effect: { kind: 'burn', turns: 1, scale: 1 } },
      true,
    )
    assert.ok(applied.success)
    assert.equal(play(), undefined)
    assert.ok(!holder.getBuff(key))
    close(victim.custom.hpRatio, 0.7)
  })
  test(id + ' distinguishes a direct hit, a fully absorbed hit and a voluntary payment', () => {
    for (const shield of [0, 3000]) {
      const { holder, victim, play } = scene(item)
      if (shield) victim.addBuff({ key: 'example', stat: 'shield', value: shield })
      const damage = play()
      close(damage.taken, shield ? 0 : 2400)
      close(damage.absorbed ?? 0, shield ? 2400 : 0)
      // Flames Afar needs >25% HP loss. The other two cones require an attack.
      const active = !(id === 21038 && shield)
      close(holder.getBuff(key)?.value ?? 0, active ? bonus : 0)
      if (id === 23014) assert.equal(holder.getBuff(key).stacks, 1)
      // Blade receives an extra 20% healing through his trace.
      close(victim.custom.hpRatio ?? 1, shield ? 1 : id === 21038 ? 0.7 + 0.15 * 1.2 : 0.7)
    }
    const { holder, victim } = scene(item)
    consumeHp(victim, target, 0.3)
    close(holder.getBuff(key).value, bonus)
    close(victim.custom.hpRatio, id === 21038 ? 0.7 + 0.15 * 1.2 : 0.7)
  })
}

test('23014 counts one teammate under Matrix even though the attack costs both allies HP', () => {
  const f = setup([1102, 1212, 1208], {
    stats: [1102, 1212, 1208].map(() => ({ hp: 8000, def: 1000, spd: 90 })),
    options: { ignoreConditions: false },
    gear: [{}, { lightcone: { id: '23014', level: 80, superimposition: 1 } }],
    enemy: { spd: 100, incoming: { target: 'first', rawDamage: 4800, energy: 0 } },
  })
  f.cast('skill', 2)
  advance(f.st, f.ctx)
  const [direct, transfer] = logToArray(f.st.log).find((e) => e.incoming).incoming
  assert.ok(direct.hpAfter < direct.hpBefore)
  assert.ok(transfer.indirect && transfer.hpAfter < transfer.hpBefore)
  assert.equal(hookApi(f.st, f.ctx, 1).getBuff('eclipse').stacks, 1)
})
