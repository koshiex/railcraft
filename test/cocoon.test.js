import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { tickCocoon, protectByNetherwing } from '../vendor/engine2/cocoon.js'
import { character, restore } from '../vendor/engine2/health.js'

// HSR 4.7. 5,000 HP and 1,000 DEF against an Lv.80 attacker.
// The first incoming hit is at AV 100. Move the next actor to isolate
// individual enemy actions without asking the rotation planner to wait.
function battle(ids, { castorice = true, raw = 12000, target = 'first', gear = [], startHpPct } = {}) {
  const f = setup(ids, {
    cycles: 6,
    gear,
    startHpPct,
    policy: ids.map(() => ({ mode: 'basicOnly' })),
    options: { castorice, details: true },
    stats: ids.map(() => ({ hp: 5000, def: 1000, spd: 10, energyRegen: 0, outgoingHeal: 0 })),
    enemy: { level: 80, spd: 100, incoming: { target, energy: 0, rawDamage: raw } },
  })
  const api = (i = 0) => hookApi(f.st, f.ctx, i)
  const rows = () => logToArray(f.st.log)
  function until(av) {
    f.st.pending = null
    f.st.units[0].nextAv = av
    advance(f.st, f.ctx)
    return rows().flatMap((e) => e.incoming ?? [])
  }
  function summon() {
    f.cast('ult', ids.indexOf(1407))
    // Isolate the time between summoning and the next dragon action.
    f.st.timers.find((t) => t.id === 'cast:netherwing').nextAv = 500
    return f.st.custom[1407].sprite
  }
  return { ...f, api, until, rows, summon }
}
test('The second OnPhase1 expires a mark once and never recreates it', () => {
  const unit = { custom: { cocoon: 2 } }
  assert.equal(tickCocoon(unit), false)
  assert.equal(tickCocoon(unit), true)
  assert.equal(tickCocoon(unit), false)
})
test('One Mooncocoon covers all remaining lethal targets, after a personal rescue and without healing', () => {
  const f = battle([1102, 1104, 1105], { target: 'all' })
  const [first, gepard, last] = f.until(110)
  assert.equal(gepard.rescue.source, '1104')
  for (const hit of [first, last]) {
    assert.equal(hit.rescue.source, '1407')
    assert.equal(hit.rescue.cocoon, true)
    close(hit.rescue.hp, 1)
    close(hit.rescue.hpRatio, 1 / 5000)
  }
  assert.ok(f.st.shared.cocoonUsed)
  assert.equal(f.api().unit.custom.healing, undefined)
  assert.equal(f.api(2).unit.custom.received.firstLethal, undefined)
})
test('Castorice in the party ignores the global switch, but an absent owner must be enabled', () => {
  for (const [ids, option, applies] of [
    [[1102], false, false],
    [[1102], true, true],
    [[1102, 1407], false, true],
  ]) {
    const f = battle(ids, { castorice: option })
    const [hit] = f.until(110)
    assert.equal(!!hit.rescue?.cocoon, applies)
    assert.equal(f.api().unit.custom.received.firstLethal, applies ? undefined : 100)
  }
})
test('Bailu gets priority over the account passive, which cannot prevent a repeat killing blow', () => {
  const f = battle([1102, 1211])
  const [one, two, three] = f.until(310)
  assert.deepEqual(
    [one, two, three].map((h) => h.rescue?.source),
    ['1211', '1407', undefined],
  )
  assert.equal(f.api().unit.custom.received.firstLethal, 300)
  assert.ok(!f.api().custom.cocoon)
})
test('One point of recovery or a fresh shield releases only its own target before the first turn', () => {
  const f = battle([1102, 1105, 1106], { target: 'all' })
  f.until(110)
  restore(f.api(), character(f.api(), 1), 0)
  assert.ok(f.api(1).custom.cocoon)
  restore(f.api(), character(f.api(), 1), 1)
  assert.ok(!f.api(1).custom.cocoon)
  close(f.api(1).custom.hpRatio, 2 / 5000)
  f.api(2).addBuff({ key: 'fresh', stat: 'shield', value: 1, duration: 2 })
  assert.ok(!f.api(2).custom.cocoon)
  assert.ok(f.api().custom.cocoon)
})
test('Expiration uses the second regular turn of the revived character, not a bonus action or an Ultimate', () => {
  const f = battle([1102])
  f.until(110)
  f.st.enemy.nextAv = 500
  f.cast('ult')
  assert.ok(f.api().custom.cocoon)
  f.act('A')
  f.until(190)
  const expired = f.rows().find((row) => row.action === 'cocoon')
  assert.equal(expired.expired.charId, '1102')
  assert.equal(expired.av, 190)
  assert.equal(f.api().unit.custom.received.firstLethal, 190)
  assert.ok(!f.api().custom.cocoon)
})
// https://hsr.keqingmains.com/castorice/ and https://ol.3dmgame.com/gl/301868_4.html
test('Netherwing takes five times the excess over the 1 HP floor before personal or global saves', () => {
  const f = battle([1104, 1407])
  const dragon = f.summon()
  const [hit] = f.until(110)
  close(hit.damage.taken, 6000)
  close(hit.rescue.dragonLoss, 5 * (6000 - 4999))
  close(dragon.hpRatio, (34000 - 5005) / 34000)
  close(f.api().custom.hpRatio, 1 / 5000)
  assert.ok(!f.api().custom.stoodUp)
  assert.ok(!f.st.shared.cocoonUsed)
  assert.equal(f.api().unit.custom.received.firstLethal, undefined)
})
test('A depleted dragon leaves immediately, detonates once without a breath and heals after the rescue', () => {
  const f = battle([1102, 1407], { raw: 30000 })
  f.summon()
  const [hit] = f.until(110)
  close(hit.rescue.dragonLoss, 34000)
  assert.equal(f.api(1).custom.sprite, null)
  assert.ok(!f.st.timers.some((t) => t.id === 'cast:netherwing'))
  const dragon = f.rows().filter((e) => e.action === 'M')
  assert.equal(dragon.length, 1)
  // Six bounces, 10% on summon and two real HP losses at 20% each.
  close(dragon[0].damage, 5000 * 0.4 * 6 * (1 + 0.1 + 0.4) * 0.5 * 1.2 * 0.9)
  assert.equal(dragon[0].hits[0].factors.rolls, 6)
  close(f.api().custom.hpRatio, (1 + 5000 * 0.06 + 800) / 5000)
  close(f.api(1).unit.energy, 0)
  assert.ok(!f.st.shared.cocoonUsed)
  const [, second] = f.until(210)
  assert.ok(second.rescue.cocoon)
  assert.equal(f.rows().filter((e) => e.action === 'M').length, 1)
})
test('Netherwing only pays for the part that made it through a shield', () => {
  const f = battle([1102, 1407])
  const dragon = f.summon()
  f.api().addBuff({ key: 'residual', stat: 'shield', value: 800, duration: 2 })
  const [hit] = f.until(110)
  close(hit.damage.absorbed, 800)
  close(hit.rescue.dragonLoss, 5 * (6000 - 800 - 4999))
  close(dragon.hpRatio, (34000 - 1005) / 34000)
})
test('A lethal DoT at 1 HP can exhaust Netherwing even when no HP loss can be recorded on the hero', () => {
  const f = battle([1102, 1407], { startHpPct: [1 / 5000, 1] })
  const dragon = f.summon()
  dragon.hpRatio = 0.1
  f.api().custom.samBurn = { level: 80, raw: 2400, left: 1 }
  f.until(50)
  const tick = f.rows().find((e) => e.action === 'burn').burn
  close(tick.amount, 0)
  close(tick.incoming[0].rescue.dragonLoss, 3400)
  assert.equal(f.api(1).custom.sprite, null)
  assert.equal(f.rows().filter((e) => e.action === 'M').length, 1)
})
test('Netherwing cannot intercept ForceKill when an earlier Mooncocoon expires', () => {
  const f = battle([1102, 1407])
  const dragon = f.summon()
  const hit = { damage: { lethal: true, cocoonExpired: true } }
  protectByNetherwing(f.api(), [{ target: f.api(), hit }])
  assert.ok(!hit.rescue)
  close(dragon.hpRatio, 1)
})
