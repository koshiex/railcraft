import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { cleanse, inflict, incapacitated } from '../vendor/engine2/enemy-effects.js'
import { runMoment } from '../vendor/engine2/overrides/_elation.js'
import { recipient } from '../vendor/engine2/recipients.js'

function fight(ids, { target = 'first', speed = 100, stats, ...config } = {}) {
  return setup(ids, {
    cycles: 1,
    enemy: { level: 80, spd: speed, incoming: { target, rawDamage: 300, energy: 10 } },
    stats: ids.map((_, i) => ({ hp: 9000, def: 2000, spd: 10, energyRegen: 0, ...stats?.[i] })),
    ...config,
  })
}

function attacks({ st, ctx }) {
  advance(st, ctx)
  return logToArray(st.log).filter((e) => e.incoming)
}

// Castorice A2. The 12% per-recipient cap resets after each action.
// https://www.prydwen.gg/star-rail/characters/castorice
test('Newbud separates an Ultimate and three subsequent enemy actions with Bailu healing', () => {
  const f = fight([1407, 1211], { speed: 210, start: 1, stats: [{}, { outgoingHeal: 0.4 }] })
  f.cast('ult', 1)
  const initial = 10200 + 2 * (9000 * 0.135 + 360) * 1.4
  close(f.st.units[0].energy, initial)
  const heal = (f.stats(1).hp * 0.054 + 144) * 1.4
  const hits = attacks(f).map((e) => e.incoming[0])
  assert.deepEqual(
    hits.map((h) => h.damage.taken),
    [90, 90, 90],
  )
  assert.ok(hits.every((h) => h.regeneration.credited === 0))
  close(f.st.units[0].energy, initial + 3 * (90 + heal))
})

function disable(f, kind = 'imprisonment', index = 1) {
  const api = hookApi(f.st, f.ctx, index)
  const hit = { position: 0, strength: 500, effect: { kind, amount: 0, fixed: true } }
  assert.ok(inflict(api, hit, true)[0].success)
  return api
}

function reactions(f, charId, action = 'F') {
  return f.logs().filter((e) => e.charId === String(charId) && e.action === action).length
}

// 4.7 Avatar_Feixiao_00_Ability, Feixiao_00_InsertCheck. Ordinary charge
// listens to allied attacks independently of whether Feixiao can act.
test('Feixiao counts Yunli’s counter while imprisoned and saves her follow-up for a later attack', () => {
  const f = fight([1221, 1220], { target: 'all' })
  const a = disable(f)
  attacks(f)
  assert.equal(reactions(f, 1221), 1)
  close(a.unit.energy, 3.5)
  assert.equal(reactions(f, 1220), 0)
  cleanse(a)
  assert.equal(reactions(f, 1220), 0)
  f.cast('basic')
  assert.equal(reactions(f, 1220), 1)
  close(a.unit.energy, 4.5)
})

test('Tribbie gets 1.5 for a counter while frozen, without spending a blocked Ultimate trigger', () => {
  const f = fight([1221, 1403], { target: 'all' })
  const a = disable(f, 'freeze')
  attacks(f)
  close(a.unit.energy, 30 + 10 + 1.5)
  f.cast('ult')
  assert.equal(reactions(f, 1403), 0)
  cleanse(a)
  assert.equal(reactions(f, 1403), 0)
  f.cast('ult')
  assert.equal(reactions(f, 1403), 1)
  close(a.unit.energy, 46.5)
})

// 4.7 Avatar_Jade_00_Ability, Passive.OnModifierRemove. A pending follow-up
// requires that both STAT_CTRL and DisableAction have gone away.
test('Jade stores Debt Collector charges until the last disabling effect is removed', () => {
  const f = fight([1221, 1314], { target: 'all' })
  f.cast('skill', 1)
  const a = disable(f)
  disable(f, 'freeze')
  a.custom.charge = 7
  attacks(f)
  assert.equal(a.custom.charge, 8)
  close(a.unit.energy, 40)
  assert.equal(cleanse(a), 'freeze')
  assert.equal(reactions(f, 1314), 0)
  assert.equal(cleanse(a), 'imprisonment')
  assert.equal(reactions(f, 1314), 1)
  assert.equal(a.custom.charge, 0)
  close(a.unit.energy, 50)
})

test('Ashveil gets fixed Energy from the ally counter, spends no charge while disabled', () => {
  const f = fight([1221, 1504], { target: 'all', stats: [{}, { energyRegen: 0.2 }] })
  const a = disable(f)
  attacks(f)
  close(a.unit.energy, 10 * 1.2 + 8)
  assert.equal(a.custom.charge, 2)
  cleanse(a)
  assert.equal(reactions(f, 1504), 0)
  f.cast('basic')
  assert.equal(reactions(f, 1504), 1)
  assert.equal(a.custom.charge, 1)
  close(a.unit.energy, 20 + 8 + 5 * 1.2)
})

test('Master Fox holds a full 240 from incoming Energy through control and fires once on cleanse', () => {
  const f = fight([1505])
  f.st.timers = []
  const a = disable(f, 'stun', 0)
  a.gainEnergy(230)
  attacks(f)
  close(a.unit.energy, 240)
  close(a.custom.fox, 240)
  assert.equal(reactions(f, 1505), 0)
  cleanse(a)
  close(a.unit.energy, 250)
  close(a.custom.fox, 10)
  assert.equal(reactions(f, 1505), 1)
})

test('Waveflair checks the Fervor threshold on stack gain, not upon removal of Imprisonment', () => {
  const f = fight([1221, 1513], { target: 'all' })
  f.st.timers = []
  const a = disable(f)
  a.custom.fervor = 9
  attacks(f)
  close(a.unit.energy, 10)
  assert.equal(a.custom.fervor, 12)
  cleanse(a)
  assert.equal(reactions(f, 1513, 'X'), 0)
  f.cast('basic')
  assert.equal(reactions(f, 1513, 'X'), 1)
  close(a.unit.energy, 15)
})

// StageAbility_Elation, BattleEventAbility_Elation_00_Skill04_01.OnStart.
test('Aha Instant dispels crowd control on Elation characters before they act', () => {
  const f = fight([1102, 1505, 1511])
  const seele = disable(f, 'freeze', 0)
  const eva = disable(f, 'stun')
  const aha = disable(f, 'imprisonment', 2)
  runMoment(aha, 10)
  assert.ok(incapacitated(seele.custom, seele.unit))
  assert.ok(!incapacitated(eva.custom, eva.unit))
  assert.ok(!incapacitated(aha.custom, aha.unit))
  assert.equal(reactions(f, 1505, 'X'), 1)
  assert.equal(reactions(f, 1511, 'X'), 1)
})

test('a direct area hit gives one Coreflame and does not refill other replacement gauges', () => {
  const f = fight([1408, 1308, 1506, 1511], { target: 'all' })
  f.st.timers = []
  const before = f.st.units.map((u) => u.energy)
  const [hit] = attacks(f)
  assert.equal(hit.incoming.length, 4)
  assert.ok(hit.incoming.every((h) => h.regeneration.special && !h.regeneration.credited))
  assert.deepEqual(
    f.st.units.map((u, i) => u.energy - before[i]),
    [1, 0, 0, 0],
  )
})

test('Silver Wolf LV.999 resists crowd control in Godmode Player', () => {
  const f = fight([1506])
  const a = hookApi(f.st, f.ctx, 0)
  a.custom.hidden = 60
  a.setEnergy(60)
  f.cast('ult')
  const hit = { position: 0, strength: 500, effect: { kind: 'freeze', fixed: true } }
  assert.equal(inflict(a, hit, true)[0].blocked, '1506')
  assert.ok(!incapacitated(a.custom, a.unit))
})

// 4.7 Avatar_Cyrene_00_Ability, PassiveSkill.MDF_FirstTimeMax.
test('an allied counter reaching 24 Recollection cleanses Cyrene once, before her first Ultimate', () => {
  const f = fight([1221, 1415], { target: 'all' })
  const a = disable(f, 'stun')
  a.setEnergy(23)
  const hit = { position: 0, strength: 500, effect: { kind: 'defDown', amount: 0.4, fixed: true } }
  assert.ok(inflict(a, hit, true)[0].success)
  attacks(f)
  close(a.unit.energy, 24)
  assert.ok(!incapacitated(a.custom, a.unit))
  assert.ok(!a.getBuff('incoming:defDown'))
  f.cast('ult', 1)
  disable(f)
  f.cast('basic')
  close(a.unit.energy, 13)
  assert.ok(incapacitated(a.custom, a.unit))
})

test('attack charge advances Mem’s own clock, so a frozen spirit loses the turn but a frozen master does not block it', () => {
  for (const seat of [0, 4]) {
    const f = fight([8007, 1102], { enemy: { attacks: 'auto', attackId: 1002017, spd: 80 } })
    f.cast('skill')
    const a = hookApi(f.st, f.ctx, 0)
    for (const timer of f.st.timers) timer.nextAv = 900
    a.custom.charge = 99
    const hit = { position: 0, strength: 500, effect: { kind: 'freeze', fixed: true } }
    assert.ok(inflict(recipient(a, seat), hit, true)[0].success)
    const [enemy] = attacks(f)
    assert.equal(enemy.av, 125)
    assert.equal(reactions(f, 8007, 'M'), seat === 0 ? 1 : 0)
    if (seat === 4) {
      assert.equal(a.custom.charge, 100)
      assert.equal(logToArray(f.st.log).find((e) => e.affliction)?.affliction.kind, 'freeze')
    }
  }
})
