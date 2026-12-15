// Trial-only behavior. Non-sampled rotation scoring stays covered separately
// by dot-team.test.js and dot-roster.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import {
  advance,
  buildContext,
  cloneState,
  hookApi,
  initialState,
  logToArray,
  startBattle,
} from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { base, close } from '../test-support/battle.js'
import { makeMember, presets } from '../server/catalog.js'
import { attempt, trials } from '../server/trials.js'

const kafka = 1005,
  swan = 1307,
  hys = 1410,
  sampo = 1108,
  serval = 1103,
  luka = 1111,
  gui = 1210,
  hook = 1109

function battle(
  ids,
  {
    enemy,
    ranks,
    cones,
    sets,
    ehr,
    levels,
    techniques = false,
    index = 0,
    details = true,
    sampled = true,
  } = {},
) {
  const ctx = buildContext(
    DATA,
    {
      team: ids.map((id, i) => ({
        charId: String(id),
        level: 80,
        eidolon: ranks?.[i] || 0,
        relics: sets?.[i] ? { set4: sets[i] } : null,
        lightcone: cones?.[i] ? { id: String(cones[i]), superimposition: 1 } : null,
        skillLevels: levels?.[i] || {},
        statOverrides: {
          atk: 1000,
          spd: 100,
          critRate: 0,
          critDmg: 0,
          effectHitRate: ehr?.[i] || 0,
          elementDmg: 0,
          energyRegen: 0,
        },
        policy: { mode: 'skillFirst', ultMode: 'off' },
      })),
      enemy: {
        level: 80,
        count: 1,
        spd: 120,
        allowBreak: false,
        effectRes: 0.4,
        res: { Thunder: 0, Physical: 0, Fire: 0, Wind: 0 },
        ...enemy,
      },
      battle: { startEnergyPct: 0, startSP: 5, cycles: 3 },
      options: { details, techniques, critMode: 'never', ignoreConditions: false },
    },
    OVERRIDES,
  )
  const st = initialState(ctx)
  if (sampled) st.rng = randomState(8675309, index)
  startBattle(st, ctx)
  return {
    ctx,
    st,
    unit: (i = 0) => hookApi(st, ctx, i),
    logs: () => logToArray(st.log),
    tick: () => advance(st, ctx),
  }
}

function checks(entry, label) {
  return (entry.checks || []).filter((c) => c.kind.startsWith(label))
}

function positions(st, owner = 0) {
  return st.enemy.dots.filter((d) => d.owner === owner).map((d) => d.position)
}

function expectRolls(entry, label, count, chance) {
  const rolls = checks(entry, label)
  assert.equal(rolls.length, count, label)
  for (const roll of rolls) assert.ok(Math.abs(roll.chance - chance) < 1e-9, label + ' ' + roll.chance)
  return rolls
}

const successful = (rolls) => rolls.filter((c) => c.success).length

// https://www.prydwen.gg/star-rail/characters/serval
test('Serval adds A2 to the base 80% before Effect RES. Shock, E2 energy and talent target the same enemies', () => {
  const variations = new Set()
  for (let index = 0; index < 64; index++) {
    const b = battle([serval], { enemy: { count: 5, controlRes: 1 }, ehr: [0.2], ranks: [2], index })
    const e = b.unit().cast('skill')
    const rolls = expectRolls(e, 'Сервал', 3, (0.8 + 0.2) * 1.2 * 0.6)
    assert.deepEqual(
      positions(b.st),
      rolls.flatMap((c, i) => (c.success ? [i] : [])),
    )
    close(b.unit().unit.energy, 15 + 30 + 4 * successful(rolls))
    // E2 does not increase the Talent level.
    close(b.st.byType.additional || 0, base * 0.72 * successful(rolls))
    variations.add(successful(rolls))
  }
  assert.equal(variations.size, 4)
})

test('Serval E4 checks only unshocked enemies and extends existing shocks without a second chance gate', () => {
  const b = battle([serval], { enemy: { count: 5 }, ranks: [4], ehr: [1] })
  const s = b.unit()
  s.cast('skill')
  b.ctx.enemyCfg.effectRes = 1
  const ult = s.cast('ult')
  expectRolls(ult, 'Сервал', 2, 0)
  assert.deepEqual(positions(b.st), [0, 1, 2])
  assert.ok(b.st.enemy.dots.every((d) => d.remaining === 4))
})

test('Serval E6 activates on actual Shock and expires when failed refreshes leave no Shock on the focus', () => {
  const b = battle([serval], { ranks: [6], enemy: { count: 3, effectRes: 0 } })
  const s = b.unit()
  s.cast('skill')
  close(s.getBuff('serval:e6')?.value, 0.3)
  assert.ok(s.cast('basic').hits.some((h) => h.note === 'Соседняя цель'))
  b.ctx.enemyCfg.effectRes = 1
  b.st.enemy.dots[0].remaining = 1
  s.cast('skill')
  b.tick()
  assert.deepEqual(positions(b.st), [1, 2])
  assert.equal(s.getBuff('serval:e6'), null)
})

test('Serval and Hook techniques check all targets separately. Resistance blocks only statuses', () => {
  for (const id of [serval, hook]) {
    const b = battle([id], { enemy: { count: 5, effectRes: 1 }, techniques: true })
    const e = b.logs().find((x) => x.action === 'T')
    assert.ok(e.damage > 0)
    expectRolls(e, id === hook ? 'Хук' : 'Сервал', 5, 0)
    assert.deepEqual(positions(b.st), [])
  }
})

test('Hook E4 uses two new rolls only after triggering the talent, including on an enhanced Skill', () => {
  const b = battle([hook], { ranks: [4], enemy: { count: 5, effectRes: 0 } })
  const h = b.unit()
  expectRolls(h.cast('skill'), 'Хук', 1, 1)
  b.ctx.enemyCfg.effectRes = 1
  expectRolls(h.cast('ult'), 'Хук', 2, 0)
  const enhanced = h.cast('enhancedSkill')
  expectRolls(enhanced, 'Хук', 3, 0)
  assert.deepEqual(positions(b.st), [0])
  assert.ok(enhanced.hits.some((x) => x.type === 'additional'))
})

// https://www.prydwen.gg/star-rail/characters/luka
test('Luka always gains Fighting Will on a resisted Skill, Technique or Ultimate, without the vulnerability', () => {
  const b = battle([luka], { enemy: { effectRes: 1 }, techniques: true })
  const l = b.unit()
  expectRolls(
    b.logs().find((e) => e.action === 'T'),
    'Лука',
    1,
    0,
  )
  close(l.custom.will, 2)
  expectRolls(l.cast('skill'), 'Лука', 1, 0)
  close(l.custom.will, 3)
  const q = l.cast('ult')
  expectRolls(q, 'Лука', 1, 0)
  close(q.damage, base * 3.3)
  close(l.custom.will, 4)
  assert.equal(l.getBuff('luka:vuln', 'enemy'), null)
  assert.equal(b.st.enemy.dots.length, 0)
})

test('Luka A6 rolls three fixed coins per cast. E6 detonates once per actual punch, including additional hits', () => {
  const counts = new Set()
  for (let index = 0; index < 48; index++) {
    const b = battle([luka], { ranks: [6], ehr: [1], index })
    const l = b.unit()
    l.cast('skill')
    b.ctx.enemyCfg.effectRes = 1
    const e = l.cast('enhancedBasic')
    const rolls = expectRolls(e, 'Лука · дополнительный удар', 3, 0.5)
    const punches = 3 + successful(rolls)
    counts.add(punches)
    assert.equal(e.hits[0].factors.rolls, punches)
    assert.equal(e.hits.filter((h) => h.type === 'dot').length, punches + 1)
    const strength = l.skillOf('skill').params[3] * l.stats().atk * 0.45 * 1.15
    close(b.st.byType.dot, strength * (l.skillOf('talent').params[1] + punches * 0.08))
    assert.equal(l.skillOf('enhancedBasic').hits[0].count, 4.5)
  }
  assert.deepEqual([...counts].sort(), [3, 4, 5, 6])
})

// https://www.prydwen.gg/star-rail/characters/sampo
// https://honkai-star-rail.fandom.com/wiki/Sampo
test('Sampo checks Wind Shear per hit. His first attack can apply zero through three stacks', () => {
  const counts = new Set()
  for (let index = 0; index < 64; index++) {
    const b = battle([sampo], { ehr: [0.5], index })
    const basic = b.unit().cast('basic')
    const rolls = expectRolls(basic, 'Сампо · Выветривание', 3, 0.585)
    const stacks = successful(rolls)
    counts.add(stacks)
    assert.equal(b.st.enemy.dots[0]?.stacks || 0, stacks)
    if (stacks) close(b.st.enemy.dots[0].hit.mult, stacks * 0.52)
  }
  assert.deepEqual([...counts].sort(), [0, 1, 2, 3])
})

test('Sampo E1 preserves all six bounces. A failed roll neither adds a stack nor refreshes duration', () => {
  const b = battle([sampo], { enemy: { count: 3, effectRes: 0 }, ehr: [0.6], ranks: [1] })
  const s = b.unit()
  const skill = s.cast('skill')
  expectRolls(skill, 'Сампо · Выветривание', 6, 1)
  const hitCounts = new Map()
  for (const { position } of skill.hits) hitCounts.set(position, (hitCounts.get(position) ?? 0) + 1)
  const expected = [...hitCounts.entries()].map(([p, count]) => [p, Math.min(count, 5), 3])
  b.tick()
  assert.deepEqual(
    b.st.enemy.dots.map((d) => [d.position, d.stacks, d.remaining]),
    expected,
  )
  b.ctx.enemyCfg.effectRes = 1
  const ult = s.cast('ult')
  expectRolls(ult, 'Сампо · Выветривание', 12, 0)
  expectRolls(ult, 'Сампо · уязвимость', 3, 0)
  assert.equal(s.getBuff('sampo:dot', 'enemy'), null)
  assert.deepEqual(
    b.st.enemy.dots.map((d) => [d.position, d.stacks, d.remaining]),
    expected,
  )
})

test('Sampo E4 can detonate five existing stacks even if the new Wind Shear roll fails', () => {
  const b = battle([sampo], { enemy: { effectRes: 0 }, ehr: [0.6], ranks: [4] })
  const s = b.unit()
  s.cast('skill')
  b.ctx.enemyCfg.effectRes = 1
  const e = s.cast('skill')
  expectRolls(e, 'Сампо · Выветривание', 6, 0)
  assert.equal(e.hits.filter((h) => h.type === 'dot').length, 6)
})

test('Sampo gives Acheron at most one Dream per action, only when a real debuff lands', () => {
  const b = battle([sampo, 1308], { enemy: { effectRes: 1 }, ehr: [1] })
  const c = b.unit(1).custom
  const start = c.dreams
  b.unit().cast('basic')
  close(c.dreams, start)
  b.ctx.enemyCfg.effectRes = 0
  b.unit().cast('basic')
  close(c.dreams, start + 1)
})

test('Only successful DoT recipients qualify for Knots. Pioneer procs only on successful casts', () => {
  for (const [id, slot] of [
    [serval, 'skill'],
    [kafka, 'ult'],
  ]) {
    let partial = 0
    for (let index = 0; index < 32; index++) {
      const b = battle([id, 1308], { enemy: { count: 3 }, sets: ['117'], index })
      const c = b.unit(1).custom
      const expected = c.knots.slice()
      b.unit().cast(slot)
      const landed = positions(b.st)
      const first = expected.indexOf(5)
      if (landed.length) expected[landed.includes(first) ? first : landed[0]]++
      assert.deepEqual(c.knots, expected)
      assert.equal(!!b.unit().getBuff('pioneer'), landed.length > 0)
      if (landed.length === 1 && landed[0] !== first) partial++
    }
    assert.ok(partial > 0)
  }
})

test('Acheron reacts to Arcana from Black Swan E6 after all ally checks regardless of party order', () => {
  for (const ids of [
    [1308, swan, serval],
    [swan, 1308, serval],
  ]) {
    for (let index = 0; index < 24; index++) {
      const b = battle(ids, { enemy: { count: 3 }, ranks: ids.map((id) => (id === swan ? 6 : 0)), index })
      const c = b.unit(ids.indexOf(1308)).custom
      const expected = c.knots.slice()
      const e = b.unit(2).cast('basic')
      const [roll] = expectRolls(e, 'Чёрный Лебедь · атака союзника E6', 1, 0.39)
      if (roll.success) expected[0]++
      assert.deepEqual(c.knots, expected)
    }
  }
})

// https://www.prydwen.gg/star-rail/characters/guinaifen
test('Guinaifen checks E1 before her Burn. Effect RES reduction scales later checks but Firekiss uses her EHR', () => {
  const b = battle([gui, hook], { enemy: { spd: 160 }, ranks: [1], ehr: [1, 0] })
  const e = b.unit().cast('skill')
  expectRolls(e, 'Гуйнайфэнь · снижение', 1, 1)
  expectRolls(e, 'Гуйнайфэнь · Горение', 1, 1)
  expectRolls(b.unit(1).cast('skill'), 'Хук', 1, 0.7)
  b.tick()
  const rolls = b.logs().flatMap((x) => checks(x, 'Гуйнайфэнь · Огненный поцелуй'))
  assert.equal(rolls.length, b.st.enemy.dots.length)
  assert.ok(rolls.every((x) => x.chance === 1))
})

test('Guinaifen A2 has 80% base chance. Firekiss and the E1 debuff must land independently', () => {
  const variants = new Set()
  for (let index = 0; index < 32; index++) {
    const b = battle([gui], { ranks: [1], index })
    expectRolls(b.unit().cast('basic'), 'Гуйнайфэнь · Горение', 1, 0.48)
    const e = b.unit().cast('skill')
    const [res] = expectRolls(e, 'Гуйнайфэнь · снижение', 1, 0.6)
    const [burn] = expectRolls(e, 'Гуйнайфэнь · Горение', 1, res.success ? 0.7 : 0.6)
    variants.add([res.success, burn.success].join())
  }
  assert.equal(variants.size, 4)
})

test('Guinaifen Technique makes four Firekiss checks on a single enemy and cannot bypass immunity', () => {
  const b = battle([gui], { techniques: true, enemy: { effectRes: 1 } })
  const e = b.logs().find((row) => row.action === 'T')
  expectRolls(e, 'Гуйнайфэнь · Огненный поцелуй', 4, 0)
  assert.equal(b.unit().getBuff('gui:kiss', 'enemy'), null)
})

// https://www.prydwen.gg/star-rail/characters/kafka
// https://www.hoyolab.com/article/20796083
test('Kafka Novaflare uses 100% base chance, separately on each enemy. Q only detonates shocks which landed', () => {
  for (let index = 0; index < 18; index++) {
    const b = battle([kafka], { enemy: { count: 5, controlRes: 1 }, ehr: [0.25], index })
    const q = b.unit().cast('ult')
    const rolls = expectRolls(q, 'Кафка · Шок', 5, 0.75)
    assert.deepEqual(
      positions(b.st),
      rolls.flatMap((c, i) => (c.success ? [i] : [])),
    )
    close(b.st.byType.dot || 0, base * 2.9 * 1.2 * successful(rolls))
    close(q.damage, 5 * base * 0.8 + (b.st.byType.dot || 0))
  }
})

test('Kafka can still detonate existing Bleed if her own Shock and E1 fail', () => {
  const b = battle([kafka, luka], { enemy: { effectRes: 1 }, ranks: [1] })
  const k = b.unit()
  k.custom.charges = 0
  b.ctx.enemyCfg.effectRes = 0
  b.unit(1).cast('skill')
  b.ctx.enemyCfg.effectRes = 1
  const q = k.cast('ult')
  expectRolls(q, 'Кафка · Шок', 1, 0)
  expectRolls(q, 'Кафка · уязвимость', 1, 0)
  assert.equal(k.getBuff('kafka:e1', 'enemy'), null)
  close(b.st.byType.dot, base * 3.38 * 1.2)
  assert.equal(q.hits.find((h) => h.type === 'dot').charId, String(luka))
})

test('Erode rolls once for each eligible hit and stops on success. Shock itself checks only once per attack', () => {
  const b = battle([kafka, serval], { enemy: { effectRes: 1, count: 3 }, cones: [23006], techniques: true })
  const k = b.unit()
  const tech = b.logs().find((e) => e.action === 'T')
  expectRolls(tech, 'Эрозия', 3, 0)
  expectRolls(tech, 'Кафка · Шок', 3, 0)
  expectRolls(k.cast('basic'), 'Эрозия', 2, 0)
  const skill = k.cast('skill')
  expectRolls(skill, 'Эрозия · цель 1', 3, 0)
  expectRolls(skill, 'Эрозия · цель 2', 1, 0)
  expectRolls(skill, 'Эрозия · цель 3', 1, 0)
  b.unit(1).cast('basic')
  const fua = b.logs().at(-1)
  assert.equal(fua.action, 'F')
  expectRolls(fua, 'Эрозия', 6, 0)
  expectRolls(fua, 'Кафка · Шок', 1, 0)
  b.ctx.enemyCfg.effectRes = 0
  expectRolls(k.cast('basic'), 'Эрозия', 1, 1)
  expectRolls(k.cast('basic'), 'Эрозия', 0, 0)
  assert.equal(k.enemy().dots.length, 1)
})

test('A failed Kafka refresh does not erase an old shock or reset its countdown', () => {
  const b = battle([kafka], { enemy: { effectRes: 0 } })
  const k = b.unit()
  k.cast('ult')
  b.tick()
  b.ctx.enemyCfg.effectRes = 1
  const q = k.cast('ult')
  assert.equal(k.enemy().dots.length, 1)
  close(k.enemy().dots[0].remaining, 1)
  close(q.damage, base * (0.8 + 2.9 * 1.2))
})

test('Hysilens applies one talent roll per distinct target using her own EHR, even when Sampo attacks', () => {
  const b = battle([sampo, hys], { enemy: { count: 3 }, ehr: [0, 1] })
  const e = b.unit(0).cast('skill')
  const hit = [...new Set(e.hits.map((h) => h.position))]
  expectRolls(e, 'Гисиленса · талант', hit.length, 1)
  expectRolls(e, 'Сампо · Выветривание', 5, 0.39)
  assert.deepEqual(positions(b.st, 1), hit)
  const inv = battle([sampo, hys], { enemy: { count: 3 }, ehr: [2, 0] })
  const attack = inv.unit().cast('skill')
  const rolls = expectRolls(attack, 'Гисиленса · талант', hit.length, 0.6)
  expectRolls(attack, 'Сампо · Выветривание', 5, 1)
  assert.deepEqual(
    positions(inv.st, 1),
    rolls.flatMap((c, i) => (c.success ? [hit[i]] : [])),
  )
})

// Avatar_Harscyline_00_Ability.GlobalTemplates. Both AddModifier tasks
// run on the same randomly chosen type, with separate chance parameters.
test('Hysilens E1 rolls independently on the same type, even on a resisted original', () => {
  const outcomes = new Set()
  for (let index = 0; index < 48; index++) {
    const b = battle([hys], { ranks: [1], index })
    const e = b.unit().cast('skill')
    const talent = expectRolls(e, 'Гисиленса · талант', 1, 0.6)[0]
    const copy = expectRolls(e, 'Гисиленса · копия E1', 1, 0.6)[0]
    const vulnerability = expectRolls(e, 'Гисиленса · уязвимость', 1, 0.6)[0]
    const statuses = b.st.enemy.dots
    assert.equal(statuses.length, Number(talent.success) + Number(copy.success))
    assert.equal(
      statuses.some((d) => d.key.endsWith(':e1')),
      copy.success,
    )
    if (statuses.length === 2) assert.equal(statuses[0].hit.element, statuses[1].hit.element)
    close(e.damage, (1400 * 0.9 * (1 + 0.2 * Number(vulnerability.success))) / 1.75)
    outcomes.add(Number(talent.success) * 2 + Number(copy.success))
  }
  assert.deepEqual([...outcomes].sort(), [0, 1, 2, 3])
})

test('Hysilens technique loops twice and each enemy resists the two statuses separately', () => {
  const counts = new Set()
  for (let index = 0; index < 10; index++) {
    const b = battle([hys], { enemy: { count: 5 }, techniques: true, index })
    const opening = b.logs().find((e) => e.action === 'trigger')
    assert.ok(opening)
    const rolls = expectRolls(opening, 'Гисиленса · техника', 10, 0.6)
    const actual = []
    for (let i = 0; i < 5; i++) {
      const n = successful(rolls.filter((c) => c.kind.includes('цель ' + (i + 1))))
      const types = b.st.enemy.dots.filter((d) => d.position === i).map((d) => d.hit.element)
      assert.equal(new Set(types).size, n)
      counts.add(n)
      actual.push(...Array(n).fill(i))
    }
    assert.deepEqual(positions(b.st).sort(), actual)
  }
  assert.deepEqual([...counts].sort(), [0, 1, 2])
})

test('each of two technique applications has an E1 roll and excludes successful primary DoTs from the next draw', () => {
  const results = new Set()
  for (let index = 0; index < 40; index++) {
    const run = () =>
      battle([hys], { enemy: { count: 3, effectRes: 0 }, techniques: true, ranks: [1], index })
    const b = run()
    const entry = b.logs().find((e) => e.action === 'trigger')
    expectRolls(entry, 'Гисиленса · техника', 6, 1)
    expectRolls(entry, 'Гисиленса · копия E1', 6, 1)
    for (let i = 0; i < 3; i++) {
      const rows = b.st.enemy.dots.filter((d) => d.position === i)
      assert.equal(rows.length, 4)
      assert.equal(new Set(rows.map((d) => d.hit.element)).size, 2)
      assert.equal(rows.filter((d) => d.key.endsWith(':e1')).length, 2)
      results.add(rows[0].hit.element)
    }
    assert.deepEqual(run().st.enemy.dots, b.st.enemy.dots)
  }
  assert.equal(results.size, 4)
})

test('the first four primary rolls sample all elemental statuses before a repeat. Fire immunity blocks both rolls', () => {
  const first = new Set()
  const fifth = new Set()
  let resisted = 0
  for (let index = 0; index < 60; index++) {
    const b = battle([hys], { enemy: { effectRes: 0 }, index })
    for (let j = 0; j < 4; j++) {
      b.unit().cast('basic')
      assert.equal(new Set(b.st.enemy.dots.map((d) => d.hit.element)).size, j + 1)
    }
    first.add(b.st.enemy.dots[0].hit.element)
    for (const d of b.st.enemy.dots) d.remaining = 1
    b.unit().cast('basic')
    const refreshed = b.st.enemy.dots.filter((d) => d.remaining === 2)
    assert.equal(refreshed.length, 1)
    fifth.add(refreshed[0].hit.element)
    const immune = battle([hys], { enemy: { effectRes: 0, burnImmune: true }, index, ranks: [1] })
    const entry = immune.unit().cast('basic')
    if (!immune.st.enemy.dots.length) {
      expectRolls(entry, 'Гисиленса · талант', 1, 0)
      expectRolls(entry, 'Гисиленса · копия E1', 1, 0)
      resisted++
    }
    assert.ok(immune.st.enemy.dots.every((d) => d.hit.element !== 'Fire'))
  }
  assert.equal(first.size, 4)
  assert.equal(fifth.size, 4)
  assert.ok(resisted > 0 && resisted < 60)
})

test('Hysilens signature rolls 80% per actual focus debuff, without rolling through a failed talent', () => {
  const b = battle([hys, sampo], { enemy: { effectRes: 1 }, ranks: [1], cones: [23047], ehr: [0.4] })
  const h = b.unit()
  const denied = b.unit(1).cast('basic')
  expectRolls(denied, 'Гисиленса · талант', 1, 0)
  assert.equal(checks(denied, 'Очарование').length, 0)
  assert.equal(h.getBuff('hys:cone', 'enemy'), null)
  assert.equal(h.getBuff('hys:speed', 1), null)
  b.ctx.enemyCfg.effectRes = 0.25
  close(h.stats().effectHitRate, 0.4)
  const hit = h.cast('skill')
  expectRolls(hit, 'Очарование', 3, 0.8 * 1.4 * 0.75) // Talent, E1 and Skill.
  const success = successful(checks(hit, 'Очарование')) > 0
  assert.equal(!!h.getBuff('hys:cone', 'enemy'), success)
  assert.equal(!!h.getBuff('hys:speed'), success)
})

test('An expired DoT decreases Enthrallment immediately without extending or rerolling the effect', () => {
  const b = battle([hys], { cones: [23047], ehr: [1], enemy: { effectRes: 0 } })
  const h = b.unit()
  h.cast('basic')
  const cone = () => h.getBuff('hys:cone', 'enemy')
  close(cone().value, 0.15) // Zone + Wind Shear + Enthrallment.
  h.enemy().dots[0].remaining = 1
  b.ctx.enemyCfg.effectRes = 1
  b.tick()
  close(cone().value, 0.1)
  close(cone().remaining, 2)
  expectRolls(h.cast('basic'), 'Очарование', 0, 0)
  close(cone().remaining, 2)
})

test('Hysilens E4 modifies the same HaloDebuff. Cyrene’s Ode cannot detonate a resisted status', () => {
  const b = battle([hys, 1415], { cones: [23047], ranks: [4], enemy: { effectRes: 1 } })
  const h = b.unit()
  expectRolls(
    b.logs().find((e) => e.charId === '1410'),
    'Очарование',
    // Avatar_Harscyline_00_Ability, lines 2587-2707. RES down is an
    // additional property of HaloDebuff's OnStack, not another status.
    1,
    0,
  )
  b.unit(1).cast('ult')
  assert.equal(h.custom.current, true)
  const basic = h.cast('basic')
  assert.equal(h.custom.current, false)
  assert.equal(basic.hits.filter((x) => x.type === 'dot').length, 0)
  b.ctx.enemyCfg.effectRes = 0
  assert.ok(h.cast('skill').hits.some((x) => x.type === 'dot'))
})

// https://www.prydwen.gg/star-rail/characters/black-swan
// https://www.hoyolab.com/article/43077005
test('Black Swan A4 entry, E2 and A2 attack use separate rolls. Five stacks are one package per hit enemy', () => {
  for (let index = 0; index < 12; index++) {
    const b = battle([swan], { enemy: { count: 5 }, ranks: [2], index })
    const s = b.unit()
    const start = b.logs()[0]
    assert.equal(start?.action, 'trigger')
    const entry = expectRolls(start, 'Чёрный Лебедь · вступление', 5, 0.39)
    const e2 = expectRolls(start, 'Чёрный Лебедь · Аркан E2', 5, 0.6)
    const def = expectRolls(start, 'Чёрный Лебедь · снижение защиты', 5, 0.6)
    const expected = entry.map((c, i) => Number(c.success) + 30 * Number(e2[i].success))
    assert.deepEqual(s.custom.arcana, expected)
    for (const [p, d] of def.entries()) {
      const effects = s.enemy(p).debuffs
      assert.equal(
        effects.some((b) => b.key === 'swan:def'),
        d.success,
      )
      assert.equal(
        effects.some((b) => b.key === 'swan:arcana'),
        expected[p] > 0,
      )
      assert.equal(
        effects.some((b) => b.key === 'swan:res:Fire'),
        expected[p] > 0,
      )
    }
    const skill = s.cast('skill')
    expectRolls(skill, 'Чёрный Лебедь · снижение защиты', 3, 0.6)
    const rolls = expectRolls(skill, 'Чёрный Лебедь · атака', 3, 0.39)
    for (const [i, r] of rolls.entries()) expected[i] += r.success ? 5 : 0
    assert.deepEqual(s.custom.arcana, expected)
  }
})

test('A fully resisted Black Swan opening has no phantom Arcana, adjacency damage, DEF shred or E1 bonus', () => {
  const b = battle([swan], { enemy: { count: 5, effectRes: 1 }, ranks: [6], techniques: true })
  const s = b.unit()
  assert.deepEqual(s.custom.arcana, [0, 0, 0, 0, 0])
  assert.equal(s.enemy().debuffs.length, 0)
  const q = s.cast('ult')
  expectRolls(q, 'Чёрный Лебедь · атака', 5, 0)
  assert.ok(s.getBuff('swan:epiphany', 'enemy')) // Ultimate itself has no base chance.
  assert.equal(checks(q, 'Чёрный Лебедь · Прозрение').length, 0)
  b.tick()
  assert.equal(b.st.byType.dot || 0, 0)
  assert.deepEqual(s.custom.arcana, [0, 0, 0, 0, 0])
})

test('Arcana splash comes only from neighbours with active stacks, including when the focus had none', () => {
  const b = battle([swan], { enemy: { count: 3, effectRes: 1 } })
  b.unit().custom.arcana = [0, 1, 0]
  b.tick()
  const dot = b.logs().find((e) => e.action === 'DoT')
  assert.equal(dot.hits.length, 2)
  close(dot.damage, (1000 * (2.4 + 0.12 + 1.8) * 0.9) / 1.8)
  expectRolls(dot, 'Чёрный Лебедь · периодический урон', 2, 0)
})

test('Epiphany rolls a fixed 50% independently for every incoming stack, with no fractional stacks in a trial', () => {
  const outcomes = new Set()
  for (let index = 0; index < 36; index++) {
    const b = battle([swan], { ehr: [2], index })
    const s = b.unit()
    const q = s.cast('ult')
    const extra = expectRolls(q, 'Чёрный Лебедь · Прозрение', 5, 0.5)
    const expected = 1 + 5 + successful(extra)
    close(s.custom.arcana[0], expected)
    outcomes.add(expected)
    b.tick()
    const natural = b.logs().find((row) => row.action === 'DoT')
    const echo = expectRolls(natural, 'Чёрный Лебедь · Прозрение', 1, 0.5)
    close(s.custom.arcana[0], expected + 1 + successful(echo))
  }
  assert.ok(outcomes.size >= 4)
})

test('Black Swan Technique repeats per enemy only after success, halving the uncapped base chance', () => {
  const b = battle([swan], { enemy: { count: 5 }, ehr: [1], techniques: true })
  const start = b.logs()[0]
  const entry = expectRolls(start, 'Чёрный Лебедь · вступление', 5, 0.78)
  for (let i = 0; i < 5; i++) {
    const rolls = checks(start, 'Чёрный Лебедь · техника · цель ' + (i + 1))
    assert.ok(rolls.length >= 2)
    for (const [j, roll] of rolls.entries()) {
      close(roll.chance, Math.min(1, (1.5 * 2 * 0.6) / 2 ** j))
      assert.equal(roll.success, j < rolls.length - 1)
    }
    close(b.unit().custom.arcana[i], Number(entry[i].success) + rolls.length - 1)
  }
})

test('Arcana checks the DoT recipient with Black Swan’s talent level and EHR, even during another hero’s detonation', () => {
  const b = battle([swan, kafka], { enemy: { count: 3 }, ehr: [0.2, 1], levels: [{ talent: 1 }] })
  const s = b.unit()
  const before = s.custom.arcana.slice()
  const q = b.unit(1).cast('ult')
  const gain = expectRolls(
    q,
    'Чёрный Лебедь · периодический урон',
    q.hits.filter((h) => h.type === 'dot').length,
    0.5 * 1.2 * 0.6,
  )
  assert.ok(gain.length >= 3)
  for (const hit of gain) if (hit.success) before[Number(hit.kind.at(-1)) - 1]++
  assert.deepEqual(s.custom.arcana, before)
  expectRolls(q, 'Кафка · Шок', 3, 1)
})

test('E6 adds two stacks on success, checks each distinct attacked enemy once and uses Black Swan’s own chance', () => {
  const b = battle([sampo, swan], { enemy: { count: 3 }, ehr: [1.8, 0], ranks: [0, 6] })
  const s = b.unit(1)
  const before = s.custom.arcana.slice()
  const e = b.unit().cast('skill')
  const hit = [...new Set(e.hits.map((h) => h.position))]
  const gain = expectRolls(e, 'Чёрный Лебедь · атака союзника E6', hit.length, 0.39)
  assert.deepEqual(
    s.custom.arcana,
    before.map((n, i) => n + (gain[hit.indexOf(i)]?.success ? 2 : 0)),
  )
})

test('A missed Arcana roll still allows E1 to shred the corresponding type of a real DoT', () => {
  const b = battle([swan, hook], { enemy: { effectRes: 1 }, ranks: [1], ehr: [0, 2] })
  const s = b.unit()
  assert.equal(s.enemy().debuffs.length, 0)
  b.ctx.enemyCfg.effectRes = 0.6
  b.unit(1).cast('skill')
  close(s.getBuff('swan:res:Fire', 'enemy')?.value, 0.25)
  assert.equal(s.getBuff('swan:res:Thunder', 'enemy'), null)
  assert.equal(s.getBuff('swan:arcana', 'enemy'), null)
  b.ctx.enemyCfg.effectRes = 1
  b.st.enemy.dots[0].remaining = 1
  b.tick()
  assert.equal(s.getBuff('swan:res:Fire', 'enemy'), null)
})

test('A seeded clone replays the same A6 checks without consuming its sibling’s stream or changing the skill kit', () => {
  const b = battle([luka], { ranks: [6] })
  b.unit().cast('skill')
  const left = cloneState(b.st)
  const right = cloneState(b.st)
  const first = hookApi(left, b.ctx, 0).cast('enhancedBasic')
  assert.deepEqual(b.st.rng, right.rng)
  assert.notDeepEqual(left.rng, right.rng)
  const second = hookApi(right, b.ctx, 0).cast('enhancedBasic')
  assert.deepEqual(first.checks, second.checks)
  close(first.damage, second.damage)
  close(b.unit().skillOf('enhancedBasic').hits[0].count, 4.5)
})

test('Sampo E0 and Kafka S1 observed stack and proc rates agree with independent binomial probabilities', () => {
  const a = battle([sampo], { ehr: [0.5], details: false })
  const b = battle([kafka], { cones: [23006], details: false })
  const n = 4096
  let stacks = 0,
    successfulAttacks = 0,
    erodes = 0
  for (let i = 0; i < n; i++) {
    const x = cloneState(a.st)
    x.rng = randomState(420, i)
    hookApi(x, a.ctx, 0).cast('basic')
    stacks += x.enemy.dots[0]?.stacks || 0
    successfulAttacks += Number(!!x.enemy.dots.length)
    const y = cloneState(b.st)
    y.rng = randomState(420, i)
    hookApi(y, b.ctx, 0).cast('basic')
    erodes += Number(!!y.enemy.dots.length)
  }
  // Each of the three Sampo hits lands at .65 × 1.5 × .6. At least one
  // success has probability 1 − .415³. Two 60% PAYN checks give 84%.
  const within = (seen, p, rolls) =>
    assert.ok(Math.abs(seen - p * rolls) < 5 * Math.sqrt(rolls * p * (1 - p)))
  within(stacks, 0.585, 3 * n)
  within(successfulAttacks, 1 - 0.415 ** 3, n)
  within(erodes, 0.84, n)
})

test('Trial replay matches every selected full attempt, including entry checks, detonations, FUA and transfers', () => {
  const profile = structuredClone(presets[3].profile)
  profile.team = [kafka, swan, hys, gui].map((id, i) => {
    const m = makeMember(String(id))
    m.eidolon = [1, 6, 1, 1][i]
    m.policy.mode = 'skillFirst'
    m.statOverrides = { effectHitRate: 0 }
    return m
  })
  profile.enemy.effectRes = 0.5
  profile.enemy.count = 3
  profile.enemy.mode = 'locked'
  profile.battle.startEnergyPct = 1
  profile.battle.cycles = 1
  profile.options.critMode = 'never'
  profile.options.techniques = true
  profile.options.beamWidth = 1
  const seed = 120745
  const series = trials({ seed, profile, iterations: 8 })
  assert.ok(new Set(series.totals).size > 1)
  for (const index of [0, series.minimum, series.maximum]) {
    const a = attempt({ seed, index, profile })
    assert.equal(a.total, series.totals[index])
    const repeat = attempt({ seed, index, profile })
    assert.deepEqual(repeat.timeline, a.timeline)
    assert.ok(a.timeline.some((e) => e.action === 'trigger' && e.checks?.length))
    assert.ok(a.timeline.some((e) => e.action === 'F' && checks(e, 'Кафка · Шок').length))
    assert.ok(
      a.timeline.some((e) => e.action === 'DoT' && checks(e, 'Чёрный Лебедь · периодический урон').length),
    )
  }
  const changed = structuredClone(profile)
  changed.enemy.effectRes = 1
  const immune = trials({ seed, profile: changed, iterations: 3 })
  assert.equal(immune.baseline, series.baseline)
  const missed = attempt({ seed, profile: changed, index: 0 })
  assert.equal(missed.byType.dot || 0, 0)
})

test('Ordinary scoring retains deterministic full application, fractional A6 expectations and no roll records', () => {
  const b = battle([swan, luka, sampo], { sampled: false, enemy: { effectRes: 1 } })
  const s = b.unit()
  s.cast('ult')
  close(s.custom.arcana[0], 8.5)
  b.unit(2).cast('basic')
  close(b.st.enemy.dots[0].stacks, 3)
  const l = b.unit(1)
  l.cast('skill')
  close(l.cast('enhancedBasic').hits[0].factors.rolls, 4.5)
  assert.ok(b.logs().every((e) => e.checks === undefined))
})

test('Guinaifen E1 rolls Effect RES individually. Each Burn uses only its own reduction', () => {
  const patterns = new Set()
  for (let index = 0; index < 30; index++) {
    const b = battle([gui], { enemy: { count: 5 }, ranks: [1], index })
    const e = b.unit().cast('skill')
    const reductions = expectRolls(e, 'Гуйнайфэнь · снижение', 3, 0.6)
    const burns = checks(e, 'Гуйнайфэнь · Горение')
    assert.equal(burns.length, 3)
    for (let p = 0; p < 3; p++) close(burns[p].chance, reductions[p].success ? 0.7 : 0.6)
    patterns.add(reductions.map((c) => +c.success).join(''))
  }
  assert.ok(patterns.size >= 4)
})

// Novaflare E1 applies to each actual target of Kafka's attack.
// https://www.prydwen.gg/star-rail/characters/kafka
test('Kafka E1 is a two-turn debuff on the recipients of that attack only', () => {
  for (const [slot, count] of [
    ['basic', 1],
    ['skill', 3],
    ['ult', 5],
  ]) {
    const b = battle([kafka], { enemy: { count: 5 }, ranks: [1], sampled: false })
    const k = b.unit()
    k.cast(slot)
    for (let pos = 0; pos < 5; pos++) {
      const d = k.enemy(pos).debuffs.find((t) => t.key === 'kafka:e1')
      if (pos < count) assert.deepEqual([d?.remaining, d?.value, d?.local], [2, 0.3, true])
      else assert.equal(d, undefined)
    }
  }
})
test('Kafka E1 can land independently of Shock. Only the matching detonations gain 30%', () => {
  let mixed = false,
    onlySides = false
  for (let index = 0; index < 64; index++) {
    const b = battle([kafka, 1308], { enemy: { count: 5 }, ranks: [1], index })
    const a = b.unit(1),
      before = a.custom.dreams,
      knots = [...a.custom.knots]
    const k = b.unit(),
      q = k.cast('ult')
    const debuffs = expectRolls(q, 'Кафка · уязвимость', 5, 0.6)
    const shock = expectRolls(q, 'Кафка · Шок', 5, 0.6)
    let expected = 0
    for (let i = 0; i < 5; i++) {
      assert.equal(
        k.enemy(i).debuffs.some((d) => d.key === 'kafka:e1'),
        debuffs[i].success,
      )
      if (shock[i].success) expected += base * 2.9 * 1.2 * (debuffs[i].success ? 1.3 : 1)
    }
    close(b.st.byType.dot || 0, expected)
    mixed ||=
      successful(debuffs) > 0 &&
      successful(debuffs) < 5 &&
      shock.some((n, p) => n.success !== debuffs[p].success)
    const positions = debuffs.flatMap((v, p) => (v.success || shock[p].success ? [p] : []))
    assert.equal(a.custom.dreams, before + Number(positions.length > 0))
    if (positions.length && !positions.includes(0)) {
      assert.ok(positions.includes(a.custom.knots.findIndex((v, i) => v > knots[i])))
      onlySides = true
    }
  }
  assert.ok(mixed && onlySides)
})
