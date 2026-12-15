import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import {
  countCorroded,
  absorbCorroded,
  corroded,
  gryphonDamage,
  primeCorrosion,
  corrode,
  releaseCorrosion,
  recoverCorrosion,
} from '../vendor/engine2/corrosion.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { cleanse } from '../vendor/engine2/enemy-effects.js'
import { party, restore } from '../vendor/engine2/health.js'

function strike(pool, after, id = 403301001) {
  const before = pool.hpRatio ?? 1
  pool.hpRatio = after
  corrode(pool, before, after, id)
}

test('Corrosion applies to HP lost to the listed attacks, not blocked hits or traps', () => {
  for (const id of [
    403201001, 403205001, 403301001, 403301002, 403302001, 403302003, 403302004, 403303001, 406301004,
    406301005,
  ]) {
    const pool = {}
    strike(pool, 1, id)
    assert.equal(pool.rallyHP, undefined)
    strike(pool, 0.7, id)
    close(pool.rallyHP, 0.85)
    close(corroded(pool), 0.15)
  }
  for (const id of [
    403201002, 403301003, 403301004, 403301005, 403301007, 403302002, 403303002, 403303003, 403303004,
    406301001, 406301002, 406301003, 201301002,
  ]) {
    const pool = {}
    strike(pool, 0.7, id)
    assert.equal(corroded(pool), 0)
    assert.equal(pool.rallyHP, undefined)
  }
})

test('Repeated attacks extend the missing band by half of each actual loss until a heal reaches its ceiling', () => {
  const pool = {}
  strike(pool, 0.7)
  strike(pool, 0.5, 201301002)
  close(pool.rallyHP, 0.75)
  close(corroded(pool), 0.25)
  pool.hpRatio = 0.74
  releaseCorrosion(pool)
  close(corroded(pool), 0.01)
  assert.equal(pool.renewal, undefined)
  pool.hpRatio = 0.75
  releaseCorrosion(pool)
  assert.equal(corroded(pool), 0)
  assert.equal(pool.rallyHP, undefined)
  assert.equal(pool.renewal, 0.5)
  strike(pool, 0.6, 201301002)
  assert.equal(corroded(pool), 0)
})

test('Daemon skill 05 starts a full band for the HP cost only, preserving a prior controller', () => {
  const fresh = {}
  strike(fresh, 0.8, 403301005)
  primeCorrosion(fresh)
  fresh.hpRatio = 0.6
  close(corroded(fresh), 0.2)
  fresh.hpRatio = 0.8
  releaseCorrosion(fresh)
  assert.equal(fresh.renewal, undefined)
  const existing = {}
  strike(existing, 0.8)
  strike(existing, 0.7, 403301005)
  primeCorrosion(existing)
  existing.hpRatio = 0.5
  close(corroded(existing), 0.35)
  existing.hpRatio = 0.9
  releaseCorrosion(existing)
  assert.equal(existing.renewal, 0.5)
})

test('One recovery per attack counts distinct direct recipients including defeated targets and excludes side damage', () => {
  const f = setup([1001], { stats: [{ hp: 10000, outgoingHeal: 0.7 }] })
  const api = hookApi(f.st, f.ctx, 0)
  strike(api.custom, 0.6)
  const hit = { charId: '1001', type: 'skill' }
  const entry = {
    hits: [
      { ...hit, positions: [0, 1], portions: [300, 400] },
      hit,
      { ...hit, position: 2, additional: true },
      { ...hit, position: 3, type: 'break' },
      { ...hit, position: 4, charId: '1002' },
    ],
  }
  recoverCorrosion(api, entry, { slot: 'skill' })
  close(api.custom.hpRatio, 0.68)
  close(entry.corrosion.restored, 800)
  assert.equal(entry.corrosion.targets, 2)
})

function battle(id = 403201002, ids = [1102], count = 1) {
  const f = setup(ids, {
    enemy: { name: 'Коррозия', toughness: 500, attackId: id, attacks: 'auto', level: 80, spd: 100, count },
    options: { details: true },
    stats: ids.map(() => ({ def: 1000, hp: 10000, spd: 10, effectRes: 1, energyRegen: 0.2 })),
    cycles: 1,
  })
  return {
    ...f,
    api: (i = 0) => hookApi(f.st, f.ctx, i),
    fight: () => {
      advance(f.st, f.ctx)
      return logToArray(f.st.log).filter((e) => e.enemyMove)
    },
  }
}

// MonsterSkillConfig 403201001 / 002, level 80, DEF multiplier .5.
// https://honkai-star-rail.fandom.com/wiki/Corrosion
const bladeAtk = 18 * 30.684488 * 0.714286
test('Four hit parts give one band per blast recipient. Neither the enemy turn nor a cleanse heals it', () => {
  const f = battle(403201002, [1102, 1105, 1209])
  const [entry] = f.fight()
  assert.equal(entry.enemyMove.hits, 4)
  assert.equal(entry.incoming.length, 3)
  assert.equal(countCorroded(f.ctx, f.st), 3)
  for (const [j, hit] of entry.incoming.entries()) {
    const expected = bladeAtk * (j === 0 ? 3.5 : 2.4) * 0.5
    close(hit.damage.taken, expected)
    close(hit.corrosion.after, (expected * 0.5) / 10000)
    const api = f.api(f.ctx.members.findIndex((m) => m.charId === hit.charId))
    cleanse(api)
    close(api.custom.hpRatio, 1 - expected / 10000)
    close(corroded(api.custom), (expected * 0.5) / 10000)
    assert.equal(api.custom.renewal, undefined)
  }
  assert.equal(countCorroded(f.ctx, f.st), 3)
})

test('A full shield prevents the initial band but not hit energy. A partly covered hit uses only residual damage', () => {
  for (const value of [20000, 300]) {
    const f = battle()
    f.st.units[0].buffs.push({ key: 'shield', stat: 'shield', value, stacks: 1 })
    const [entry] = f.fight(),
      hit = entry.incoming[0]
    const loss = Math.max(0, bladeAtk * 3.5 * 0.5 - value)
    close(hit.damage.taken, loss)
    close(corroded(f.api().custom), (loss * 0.5) / 10000)
    close(hit.energyAfter, 12)
    if (!loss) assert.equal(hit.corrosion, undefined)
  }
})

test('A complete recovery gives exactly one additive +50% next attack. Five targets recover all missing band', () => {
  const f = battle(403201002, [1003], 5)
  f.fight()
  const pending = bladeAtk * 3.5 * 0.5 * 5 * 0.5
  f.cast('ult')
  const ult = f.logs().at(-1)
  assert.equal(ult.corrosion.targets, 5)
  close(ult.corrosion.restored, pending)
  close(ult.corrosion.after, 0)
  close(ult.heals[0].restored, pending)
  assert.equal(f.api().custom.rallyHP, undefined)
  assert.equal(f.api().custom.renewal, 0.5)
  f.cast('basic')
  f.cast('basic')
  const [, first, second] = f.logs()
  assert.equal(first.corrosion.renewal, true)
  close(first.corrosion.bonus, 0.5)
  assert.equal(second.corrosion, undefined)
  close(first.hits[0].factors.bonus, second.hits[0].factors.bonus + 0.5)
  assert.equal(f.api().custom.renewal, undefined)
})

test('An ordinary heal unlocks Renewal only at the upper edge and a support cast leaves it intact', () => {
  const f = battle(403201002, [1001])
  f.fight()
  const api = f.api()
  const t = party(api)[0]
  const band = corroded(t.pool) * t.max
  restore(api, t, band - 1, false, 0, true)
  close(corroded(t.pool) * t.max, 1)
  assert.equal(t.pool.renewal, undefined)
  restore(api, t, 1, false, 0, true)
  assert.equal(t.pool.renewal, 0.5)
  f.cast('skill')
  assert.equal(t.pool.renewal, 0.5)
  f.cast('basic')
  assert.equal(f.logs().at(-1).corrosion.renewal, true)
  assert.equal(t.pool.renewal, undefined)
})

test('Matrix redirects HP loss, not the Corrosion controller, when the daemon strikes only Gepard', () => {
  const f = battle(4033010, [1104, 1208])
  f.cast('skill', 1)
  const [first] = f.fight()
  assert.equal(first.enemyMove.id, 403301001)
  const [direct, transfer] = first.incoming
  const raw = 18 * 30.684488 * 3
  assert.equal(direct.charId, '1104')
  assert.equal(direct.maxHp, 10600)
  close(direct.corrosion.after, (raw * 0.35 * 0.5 * 0.82 * 0.5) / 10600)
  assert.equal(transfer.charId, '1208')
  assert.equal(transfer.indirect, true)
  close(transfer.damage.taken, raw * 0.65 * 0.5 * 0.82)
  assert.equal(transfer.corrosion, undefined)
  assert.equal(transfer.energyAfter, transfer.energyBefore)
})

test('A spirit and its master carry independent bands. Absorption removes both without restoring HP or granting Renewal', () => {
  const f = battle(4033030, [1413])
  f.st.units[0].nextAv = 101
  const [a] = f.fight()
  const hero = f.api().custom,
    pet = hero.sprite
  assert.equal(a.enemyMove.id, 403303001)
  assert.deepEqual(
    a.incoming.map((x) => x.charId),
    ['1413', '11413'],
  )
  const loss = 18 * 30.684488 * 3 * 0.5
  close(corroded(hero), (loss * 0.5) / 10000)
  close(corroded(pet), (loss * 0.5) / 5000)
  assert.equal(countCorroded(f.ctx, f.st), 2)
  const prior = hero.hpRatio
  const petBefore = pet.hpRatio
  const action = { hits: [{ charId: '1413', memo: true, type: 'memo' }] }
  recoverCorrosion(f.api(), action, { slot: 'memo' })
  close(action.corrosion.restored, loss * 0.1)
  close(hero.hpRatio, prior)
  close(pet.hpRatio, petBefore + (loss * 0.1) / 5000)
  assert.equal(absorbCorroded(f.ctx, f.st), 2)
  assert.equal(absorbCorroded(f.ctx, f.st), 0)
  close(hero.hpRatio, prior)
  close(pet.hpRatio, petBefore + (loss * 0.1) / 5000)
  for (const pool of [hero, pet]) {
    assert.equal(pool.renewal, undefined)
    assert.equal(pool.rallyHP, undefined)
  }
})

// Monster_XP_Elite01_02, Skill02_Ball_Fire. A solo defender can be hit
// by all five projectiles. The remaining shield is spent only once.
test('A lone defender receives five energy grants but only the real HP deficit contributes to Corrosion', () => {
  const f = battle(4033010)
  f.api().addBuff({ key: 'giant', stat: 'shield', value: 829, duration: 1 })
  const [opener, volley] = f.fight()
  assert.equal(opener.incoming[0].corrosion, undefined)
  assert.equal(volley.enemyMove.id, 403301002)
  assert.deepEqual(volley.targeting.path, Array(5).fill('1102'))
  const hit = volley.incoming[0]
  const lost = 18 * 30.684488 * (3 + 5 * 2.4) * 0.5 - 829
  close(hit.damage.taken, lost)
  close(hit.hpAfter, 1 - lost / 10000)
  close(hit.corrosion.after, (0.5 * lost) / 10000)
  close(hit.regeneration.base, 50)
  close(hit.energyAfter, 72)
  assert.equal(countCorroded(f.ctx, f.st), 1)
})

test('No valid recipient means no heal or consumption. An unsampled bounce uses only its guaranteed distinct count', () => {
  const f = battle()
  const api = f.api()
  strike(api.custom, 0.6)
  api.custom.renewal = 0.5
  const passive = { hits: [{ charId: '1102', type: 'dot', position: 0 }] }
  recoverCorrosion(api, passive, { slot: 'skill' })
  close(api.custom.hpRatio, 0.6)
  assert.equal(api.custom.renewal, 0.5)
  assert.equal(passive.corrosion, undefined)
  const one = {
    hits: [
      {
        charId: '1102',
        type: 'skill',
        positions: [0, 1, 2],
        portions: [0.3, 0.3, 0.4],
        uncertainTarget: true,
        renewal: 0.5,
      },
    ],
  }
  recoverCorrosion(api, one, { slot: 'skill' })
  close(api.custom.hpRatio, 0.64)
  assert.equal(api.custom.renewal, undefined)
  assert.equal(one.corrosion.targets, 1)
})

test('A fresh controller can replace a cost-only band and renewal applies after the newly observed hit', () => {
  const pool = { hpRatio: 0.7 }
  primeCorrosion(pool)
  pool.hpRatio = 0.5
  strike(pool, 0.4, 201301002)
  close(corroded(pool), 0.25)
  pool.hpRatio = 0.65
  releaseCorrosion(pool)
  assert.equal(pool.rallyHP, undefined)
  assert.equal(pool.rallyCostOnly, undefined)
  assert.equal(pool.renewal, 0.5)
})

test('Dark Sun Gryphon snapshots only the missing band before mitigation and its last three hit parts do not repeat it', () => {
  const f = battle(4033030)
  const api = f.api()
  const pool = api.custom
  close(gryphonDamage(api), 0)
  strike(pool, 0.68, 403303001)
  close(gryphonDamage(api), 0.55 * 0.16 * 10000)
  pool.hpRatio = 0.76
  close(gryphonDamage(api), 0.55 * 0.08 * 10000)
  assert.equal(absorbCorroded(f.ctx, f.st), 1)
  close(gryphonDamage(api), 0)
  close(pool.hpRatio, 0.76)
})

// Monster_W4_Griffin_01 Skill01_Phase02_Insert, plus the independent
// Monster_W4_Shooter_01 Skill01. Both use the archer's own passive.
test('Black Tide archer applies its own band to every recipient, including a lone fight without its Gryphon', () => {
  const f = battle(403205002, [1102, 1105])
  const [volley] = f.fight()
  assert.equal(volley.enemyMove.id, 403205001)
  assert.equal(volley.incoming.length, 2)
  const taken = 18 * 30.684488 * 2.5 * 0.5
  for (const hit of volley.incoming) {
    close(hit.damage.taken, taken)
    close(hit.corrosion.after, (taken * 0.5) / 10000)
    close(hit.energyAfter, 12)
  }
  assert.equal(countCorroded(f.ctx, f.st), 2)
  f.cast('basic')
  close(f.logs().at(-1).corrosion.restored, taken * 0.1)
})

// FireProwler_00 Skill02 uses PassiveSkill02[0] or [1] and [2].
// https://honkai-star-rail.fandom.com/wiki/Flame_Reaver_of_the_Deepest_Dark
test('Flame Reaver transfers 60% or 80% depending on phase, and the active controller retains its rate until removed', () => {
  for (const [phase, rate] of [
    [1, 0.6],
    [2, 0.8],
  ]) {
    const f = battle(4034010)
    const api = f.api()
    const pool = api.custom
    strike(pool, 0.9, 403401001)
    assert.equal(corroded(pool), 0)
    pool.hpRatio = 0.7
    corrode(pool, 0.9, 0.7, 403401002, phase)
    close(corroded(pool), rate * 0.2)
    strike(pool, 0.6, 403401001)
    close(corroded(pool), rate * 0.3)
    f.cast('basic')
    const hit = f.logs().at(-1)
    close(hit.corrosion.restored, rate * 0.3 * 0.2 * 10000)
    close(corroded(pool), rate * 0.3 * 0.8)
    restore(api, party(api)[0], 3000, false, 0, true)
    close(pool.renewal, 0.3)
    f.cast('basic')
    const spent = f.logs().at(-1)
    close(spent.hits[0].factors.bonus, 1.3)
    close(spent.corrosion.bonus, 0.3)
    assert.equal(spent.corrosion.renewal, true)
    assert.equal(pool.renewal, undefined)
    strike(pool, 0.5, 403401001)
    assert.equal(corroded(pool), 0)
    strike(pool, 0.3, 403201001)
    close(corroded(pool), 0.1)
    pool.hpRatio = 0.4
    releaseCorrosion(pool)
    close(pool.renewal, 0.5)
  }
})
