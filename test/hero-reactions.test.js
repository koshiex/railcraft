import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { cleanse, inflict } from '../vendor/engine2/enemy-effects.js'
import { consumeHp } from '../vendor/engine2/health.js'
import { randomState } from '../vendor/engine2/random.js'
import { recipient, spiritOf } from '../vendor/engine2/recipients.js'

const archer = (spd) => ({
  attackId: 3002020,
  level: 80,
  spd,
  maxHp: 100000,
  weak: [],
  res: {},
  toughness: 100,
})
function scene(ids, opts = {}) {
  const f = setup(ids, {
    cycles: 1,
    options: { ignoreConditions: false, details: true },
    stats: ids.map(() => ({ hp: 8000, def: 1000, spd: 10, effectRes: 0, energyRegen: 0, outgoingHeal: 0 })),
    enemy: { attacks: 'auto', ...archer(100) },
    ...opts,
  })
  function api(i = 0) {
    return hookApi(f.st, f.ctx, i)
  }
  function play() {
    advance(f.st, f.ctx)
    return logToArray(f.st.log)
  }
  return { ...f, api, play }
}
function affect(api, kind, extra = {}) {
  return inflict(
    api,
    { position: 0, strength: 1200, effect: { kind, scale: 1, turns: 2, amount: 0.2, ...extra } },
    true,
  )[0]
}

// Avatar_Mydeimos_00: Passive01Modifier.OnHPChange checks TeamDark, not the focus.
test('Mydei A6 doubles charge from either enemy position, but not from allied HP consumption', () => {
  for (const fast of [0, 1]) {
    const enemy = { attacks: 'auto', count: 2, ...archer(fast ? 20 : 100), sides: [archer(fast ? 100 : 20)] }
    const f = scene([1404], { enemy })
    consumeHp(f.api(), 0, 0.1)
    close(f.api().custom.charge, 10)
    const [attack] = f.play().filter((e) => e.incoming)
    assert.equal(attack.position, fast)
    close(attack.incoming[0].damage.taken, 828.481176)
    close(f.api().custom.charge, 10 + (828.481176 / 8000) * 200)
  }
})
test('Mydei A6 credits enemy DOT damage even outside the attacker’s turn', () => {
  const f = scene([1404], { stats: [{ hp: 8000, def: 1000, spd: 200 }] })
  affect(f.api(), 'burn')
  f.play()
  // 1200 × 1000/(1000+1000) = 600 damage, doubled by 8000 HP at battle entry.
  close(f.api().custom.charge, 15)
})
// Novaflare 1120504 uses HealHP, unlike the HP assignment on Blade’s Ultimate.
test('Blade follow-up heals through the party pipeline and gives Castorice Newbud exactly once', () => {
  const f = scene([1205, 1407], {
    enemy: { spd: 100, incoming: { target: 'first', hpLoss: 0.1, energy: 0 } },
  })
  const blade = f.api()
  for (let n = 0; n < 4; n++) consumeHp(blade, 0, 0.1)
  const start = f.api(1).unit.energy
  f.play()
  close(blade.custom.hpRatio, 0.8)
  close(blade.custom.tally, 4000 + 2400 * 0.25)
  close(f.api(1).unit.energy - start, 800 + 2400)
  close(blade.unit.custom.healing, 2400)
  close(blade.unit.custom.restored, 2400)
})
test('Blade’s Ultimate sets low HP to half without HealHP credit and retains half the capped tally', () => {
  const f = scene([1205, 1407], { startHpPct: [0.2, 1] })
  const start = f.api(1).unit.energy
  f.cast('ult')
  close(f.api().custom.hpRatio, 0.5)
  close(f.api().custom.tally, 0)
  close(f.api(1).unit.energy, start)
  const g = scene([1205])
  consumeHp(g.api(), 0, 0.95)
  g.cast('ult')
  close(g.api().custom.hpRatio, 0.5)
  close(g.api().custom.tally, 8000 * 0.9 * 0.5)
})
test('March E2 gives the entry shield to the lowest HP percentage, preserving its independent duration', () => {
  const f = scene([1102, 1105, 1001], { gear: [{}, {}, { eidolon: 2 }], startHpPct: [1, 0.3, 0.6] })
  const shield = f.api(1).getBuff('march:e2')
  assert.ok(shield)
  close(shield.value, 0.24 * 1000 + 320)
  assert.equal(shield.remaining, 3)
  assert.ok(!f.api(0).getBuff('march:e2'))
})
test('Lynx E2 blocks one debuff per Survival Response application, without consuming it on a simple delay', () => {
  const f = scene([1102, 1110], { gear: [{}, { eidolon: 2 }] })
  f.cast('skill', 1)
  assert.ok(affect(f.api(), 'delay', { delay: 0.2 }).success)
  assert.equal(affect(f.api(), 'burn').blocked, '1110')
  assert.ok(affect(f.api(), 'freeze').success)
  f.cast('skill', 1)
  assert.equal(affect(f.api(), 'defDown').blocked, '1110')
  assert.ok(f.api().custom.threats.freeze)
  assert.ok(affect(f.api(), 'burn').success)
})
test('Robin E4 removes control from heroes and active memosprites before advancing them and leaves DOTs', () => {
  for (const eidolon of [3, 4]) {
    const f = scene([8007, 1309], { gear: [{}, { eidolon }], start: 1 })
    f.cast('skill')
    const mem = recipient(f.api(), spiritOf(0))
    assert.ok(affect(mem, 'freeze').success)
    assert.ok(affect(f.api(), 'imprisonment').success)
    assert.ok(affect(f.api(), 'burn').success)
    f.cast('ult', 1)
    assert.equal(Boolean(f.api().getBuff('incoming:imprisonment')), eidolon < 4)
    assert.equal(Boolean(mem.custom.threats.freeze), eidolon < 4)
    assert.ok(f.api().custom.threats.burn)
  }
})
// Avatar_Klara_SkillTree01 fires before the damage. The 35% fixed roll can
// remove a previous Freeze in time for the counter against this very attack.
test('Clara A2 can free her before the attack, while a failed roll leaves the attacker marked', () => {
  for (const [seed, removed] of [
    [1, false],
    [2, true],
  ]) {
    const f = scene([1107])
    assert.ok(affect(f.api(), 'freeze').success)
    f.st.rng = randomState(seed, 1)
    const events = f.play()
    assert.equal(Boolean(f.api().custom.threats.freeze), !removed)
    assert.equal(events.filter((e) => e.action === 'F').length, Number(removed))
    assert.equal(f.st.enemy.markedByClara, true)
    const check = events.find((e) => e.incoming).checks.find((c) => c.kind.startsWith('Клара'))
    close(check.chance, 0.35)
    assert.equal(check.success, removed)
  }
})
test('Clara A2 removes the newest negative status before mitigation, even under control', () => {
  const f = scene([1107])
  affect(f.api(), 'freeze')
  affect(f.api(), 'defDown')
  f.st.rng = randomState(2, 1)
  const hit = f.play().find((e) => e.incoming)
  close(hit.incoming[0].damage.defense, 0.5)
  assert.ok(!f.api().getBuff('incoming:defDown'))
  assert.ok(f.api().custom.threats.freeze)
})
test('Arlan E2 clears one debuff on both Skill and Ultimate but not on Basic', () => {
  for (const eidolon of [1, 2]) {
    const f = scene([1008], { gear: [{ eidolon }], start: 1 })
    affect(f.api(), 'burn')
    affect(f.api(), 'slow')
    f.cast('basic')
    assert.ok(f.api().getBuff('incoming:slow'))
    f.cast('skill')
    assert.equal(Boolean(f.api().getBuff('incoming:slow')), eidolon === 1)
    assert.ok(f.api().custom.threats.burn)
    f.cast('ult')
    assert.equal(Boolean(f.api().custom.threats.burn), eidolon === 1)
  }
})
test('March, Lynx, Huohuo and Luocha remove the newest debuff even if an older one is a control effect', () => {
  for (const [id, slot] of [
    [1001, 'skill'],
    [1110, 'ult'],
    [1203, 'skill'],
    [1217, 'skill'],
  ]) {
    const f = scene([1102, id], { start: 1 })
    affect(f.api(), 'freeze')
    affect(f.api(), 'burn')
    f.cast(slot, 1)
    assert.ok(f.api().custom.threats.freeze, String(id))
    assert.ok(!f.api().custom.threats.burn, String(id))
  }
})

// These abilities are queued on removing control, not on the next damage event.
test('Blade can release a stored follow-up as soon as the last control effect is removed', () => {
  const f = scene([1205], { enemy: { spd: 100, incoming: { target: 'first', hpLoss: 0.1, energy: 0 } } })
  const blade = f.api()
  for (let n = 0; n < 4; n++) consumeHp(blade, 0, 0.1)
  affect(blade, 'freeze')
  affect(blade, 'imprisonment')
  f.play()
  assert.equal(blade.custom.charge, 5)
  assert.equal(cleanse(blade, true), 'imprisonment')
  assert.equal(blade.custom.charge, 5)
  assert.equal(cleanse(blade, true), 'freeze')
  assert.equal(blade.custom.charge, 0)
  assert.equal(f.logs().filter((e) => e.action === 'F').length, 1)
})
test('Mydei waits for control to end before entering Vendetta from received damage', () => {
  const f = scene([1404], { enemy: { spd: 100, incoming: { target: 'first', hpLoss: 0.5, energy: 0 } } })
  const api = f.api()
  affect(api, 'freeze')
  f.play()
  assert.equal(api.custom.vendetta, false)
  close(api.custom.charge, 100)
  assert.equal(cleanse(api, true), 'freeze')
  assert.equal(api.custom.vendetta, true)
  close(api.custom.charge, 0)
})
test('Mydei enters Vendetta immediately when DOT damage supplies the missing charge', () => {
  const f = scene([1404], { stats: [{ hp: 8000, def: 1000, spd: 200 }] })
  // 50% HP lost to a DOT grants 100 Charge before his first action.
  affect(f.api(), 'burn', { scale: 8000 / 1200 })
  f.play()
  assert.equal(f.api().custom.vendetta, true)
  close(f.api().custom.charge, 0)
})
test('Fu Xuan reverses an injury present at battle entry exactly at the 50% threshold', () => {
  const f = scene([1208], { startHpPct: [0.5] })
  close(f.api().custom.hpRatio, 0.95)
  assert.equal(f.api().custom.charges, 0)
  const above = scene([1208], { startHpPct: [0.51] })
  close(above.api().custom.hpRatio, 0.51)
  assert.equal(above.api().custom.charges, 1)
})
test('Fu Xuan waits for release from control before spending her reversal charge', () => {
  const f = scene([1208], { enemy: { spd: 100, incoming: { target: 'first', hpLoss: 0.6, energy: 0 } } })
  affect(f.api(), 'freeze')
  f.play()
  close(f.api().custom.hpRatio, 0.4)
  assert.equal(f.api().custom.charges, 1)
  assert.equal(cleanse(f.api()), 'freeze')
  close(f.api().custom.hpRatio, 0.94)
  assert.equal(f.api().custom.charges, 0)
})
test('Luocha responds to an ally’s burn before that ally needs to take an action', () => {
  const f = scene([1102, 1203], {
    stats: [{ hp: 8000, def: 1000, spd: 200 }, { spd: 10 }],
    startHpPct: [0.55, 1],
  })
  affect(f.api(), 'burn')
  f.play()
  close(f.api().custom.hpRatio, (0.55 * 8000 - 600 + 1400) / 8000)
  assert.equal(f.api(1).custom.cooldown, 2)
  assert.equal(f.api(1).unit.energy, 10)
  assert.equal(f.st.sp, 5)
})
test('Clara E6 marks an attacker even when her separate 50% counter roll fails', () => {
  const f = scene([1102, 1107], {
    gear: [{}, { eidolon: 6 }],
    enemy: { spd: 100, incoming: { target: 'first', hpLoss: 0.1, energy: 0 } },
  })
  const events = f.play()
  assert.equal(events.filter((e) => e.action === 'F').length, 0)
  assert.equal(f.st.enemy.markedByClara, true)
})

// 17173's 4.2 enhanced Huohuo rotation, without ERR or enemy attacks.
// https://news.17173.com/content/04222026/121306060.shtml
test('Huohuo 1121704 gains 85 Energy across seven turns, three Ultimates and two Skills', () => {
  const f = setup([1217, 1105, 1106, 1109], {
    start: 1,
    stats: [120, 110, 100, 90].map((spd) => ({ spd, energyRegen: 0, hp: 5000 })),
    policy: [{}, { mode: 'basicOnly' }, { mode: 'basicOnly' }, { mode: 'basicOnly' }],
  })
  for (const i of [0, 1, 2]) f.cast('ult', i)
  for (const code of ['E', 'A', 'A', 'A', 'E', 'A', 'A']) f.act(code)
  assert.equal(f.st.units[0].turns, 2)
  close(f.st.units[0].energy, 5 + 2 * 30 + 10 * 2)
})
test('Enhanced Divine Provision recalculates lowest HP after healing the actor, then checks the 50% threshold', () => {
  // At 8000 HP each instance restores 480, or 6% of the recipient's HP.
  const f = scene([1106, 1217, 1109], { startHpPct: [0.47, 1, 0.48] })
  const before = f.api(1).unit.energy
  f.cast('ult')
  close(f.api().custom.hpRatio, 0.53)
  close(f.api(2).custom.hpRatio, 0.54)
  close(f.api(1).unit.energy - before, 2)
})
test('Enhanced Divine Provision can heal one subject three times and removes the newest debuff each time', () => {
  const f = scene([1106, 1217], { startHpPct: [0.2, 1] })
  const before = f.api(1).unit.energy
  for (const key of ['slow', 'burn', 'defDown', 'weaken']) affect(f.api(), key)
  f.cast('ult')
  close(f.api().custom.hpRatio, 0.38)
  close(f.api(1).unit.energy - before, 3)
  assert.equal(f.api(1).custom.cleanses, 3)
  assert.ok(f.api().getBuff('incoming:slow'))
  assert.ok(!f.api().getBuff('incoming:weaken'))
  assert.ok(!f.api().getBuff('incoming:defDown'))
  assert.ok(!f.api().custom.threats.burn)
})

// Luocha Passive01_QuickHealthHP listens for a negative HP change. A low
// starting value or a previous hit received during control is insufficient.
test('Luocha waits for an actual loss while able to act before his automatic Skill', () => {
  const f = scene([1102, 1203], { startHpPct: [0.4, 1] })
  f.cast('basic')
  close(f.api().custom.hpRatio, 0.4)
  affect(f.api(1), 'freeze')
  consumeHp(f.api(), 0, 0.05)
  cleanse(f.api(1), true)
  f.cast('basic')
  close(f.api().custom.hpRatio, 0.35)
  consumeHp(f.api(), 0, 0.05)
  f.cast('basic')
  close(f.api().custom.hpRatio, 0.3 + 1400 / 8000)
  close(f.api(1).unit.energy, 10)
})

// https://hsr.keqingmains.com/misc/memosprite-mechanics/
// The line is Trailblazer, Mem, Seele, March, Huohuo after the summon.
test('Huohuo’s Skill heals the two neighbours of the selected hero in the current formation', () => {
  const f = scene([8007, 1102, 1001, 1217], { policy: [{}, {}, {}, { buffTarget: 1102 }] })
  const healed = () => f.cast('skill', 3).heals.map((h) => [h.target, !!h.memo, Math.round(h.healing)])
  assert.deepEqual(healed(), [
    ['1102', false, 2560],
    ['8007', false, 2048],
    ['1001', false, 2048],
  ])
  f.cast('skill', 0)
  assert.deepEqual(healed(), [
    ['1102', false, 2560],
    ['8007', true, 2048],
    ['1001', false, 2048],
  ])
})
test('A memosprite immediately to the right of its owner occupies the only adjacent slot at the edge', () => {
  const f = scene([8007, 1102, 1217], { policy: [{}, {}, { buffTarget: 8007 }], startHpPct: [0.5, 0.5, 0.5] })
  f.cast('skill', 0)
  const mem = recipient(f.api(), spiritOf(0))
  mem.custom.hpRatio = 0.25
  f.cast('skill', 2)
  close(f.api().custom.hpRatio, 0.5 + 2560 / 8000)
  close(mem.custom.hpRatio, Math.min(1, 0.25 + 2048 / mem.stats().hp))
  close(f.api(1).custom.hpRatio, 0.5)
})
