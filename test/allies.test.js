import assert from 'node:assert/strict'
import test from 'node:test'
import { presets, makeMember } from '../server/catalog.js'
import { run, rank, preview } from '../server/model.js'

function original() {
  const profile = structuredClone(presets[7].profile)
  profile.enemy = structuredClone(presets[11].profile.enemy)
  profile.team = ['1212', '1205', '1101', '1217'].map(makeMember)
  return profile
}
function plan(team, i = 0, modify = () => {}) {
  const profile = original()
  profile.team = team.map((n) => makeMember(String(n)))
  modify(profile.team[i])
  return preview(profile, i).support
}

test('Swapping Blade’s boots in an auto team discloses a support retarget. Locking Bronya keeps the intended comparison', () => {
  const p = original()
  // At two cycles the retarget alone reverses the result. At three
  // cycles a mixed priority can beat the old baseline even when locked.
  p.battle.cycles = 2
  const alt = structuredClone(p.team[1])
  alt.relics.mainStats.feet = 'hpPct'
  const support = { target: '1212', auto: true, kind: 'ally' }
  assert.deepEqual(preview(p, 2).support, support)
  assert.deepEqual(run(p).byMember[2].support, support)
  const read = () => rank(p, 1, [alt]).rows.find((x) => x.index === 0)
  const auto = read()
  assert.ok(auto.difference > 0)
  assert.ok(auto.retarget.some((x) => x.charId === '1101' && x.from === '1212' && x.to === '1205'))
  p.team[2].policy.buffTarget = '1212'
  const fixed = read()
  assert.ok(fixed.difference < 0)
  assert.equal(fixed.retarget?.some((x) => x.charId === '1101') ?? false, false)
  assert.deepEqual(preview(p, 2).support, { ...support, auto: false })
  assert.deepEqual(run(p).byMember[2].support, { ...support, auto: false })
  p.battle.cycles = 3
  const longer = read()
  assert.equal(longer.retarget?.some((x) => x.charId === '1101') ?? false, false)
  const direct = structuredClone(p)
  direct.team[1] = alt
  assert.equal(longer.total, run(direct).total)
  assert.ok(longer.difference > 0)
})
test('Report the intended ally only for a real effect, preserving explicit and special fallback priorities', () => {
  assert.equal(plan([1101]), undefined)
  assert.equal(plan([1205, 1101]), undefined)
  assert.equal(plan([1225, 1511, 1317]).target, '1317')
  assert.equal(
    plan([1225, 1317], 0, (m) => {
      m.eidolon = 6
    }).kind,
    'team',
  )
  assert.equal(plan([8007, 1511, 1407]).target, '1407')
  assert.equal(
    plan([8008, 1511, 1407], 0, (m) => {
      m.policy.buffTarget = '1511'
    }).target,
    '1511',
  )
  for (const id of [1503, 1511, 8009, 8010]) {
    const team = [id, 1102, 1505, 1506]
    assert.equal(plan(team).target, '1506')
    assert.equal(
      plan(team, 0, (m) => {
        m.policy.buffTarget = '1102'
      }).target,
      '1102',
    )
  }
  assert.equal(plan([1415, 1212, 1205]).kind, 'preference')
  assert.equal(plan([1415, 1212, 1205]).target, undefined)
  assert.equal(
    plan([1415, 1212, 1205], 0, (m) => {
      m.policy.buffTarget = '1205'
    }).target,
    '1205',
  )
  assert.equal(plan([1217, 1102]).kind, 'healing')
})
test('Featured teams give their carry a stable support assignment even across gear swaps', () => {
  for (const [n, slots] of [
    [0, [1, 2]],
    [1, [1]],
    [5, [2, 3]],
    [7, [2]],
    [8, [2]],
    [9, [2]],
    [10, [1, 2]],
    [12, [1]],
    [19, [2]],
    [21, [2, 3]],
  ]) {
    const p = presets[n].profile
    for (const i of slots) {
      assert.equal(p.team[i].policy.buffTarget, p.team[0].charId, presets[n].name)
      assert.equal(preview(p, i).support.target, p.team[0].charId)
    }
  }
})

test('A specialized auto recipient and the same manual choice yield the same Fugue E1 and S2 recommendations', () => {
  const p = structuredClone(presets[2].profile)
  p.enemy.attacks = 'off'
  p.team[1] = structuredClone(presets[12].profile.team[1])
  p.team[2] = makeMember('1210')
  for (const m of p.team) m.policy.buffTarget = null
  const m = p.team[1]
  m.policy = {
    ...m.policy,
    mode: 'priority',
    rules: [{ when: 'noBuff', value: 0, action: 'E' }],
    fallback: 'A',
  }
  const manual = structuredClone(p)
  manual.team[1].policy.buffTarget = '1310'
  assert.equal(preview(p, 1).support.target, '1310')
  const a = run(p),
    b = run(manual)
  assert.equal(a.rotation['1225'].split(' ')[1], 'A+')
  assert.deepEqual(a.rotation, b.rotation)
  assert.equal(a.total, b.total)
  const compare = (profile) => {
    const build = profile.team[1]
    const { rows } = rank(profile, 1, [
      { ...build, eidolon: 1 },
      { ...build, lightcone: { ...build.lightcone, superimposition: 2 } },
    ])
    return rows.map((r) => [r.index, r.total, r.delta])
  }
  const result = compare(p)
  assert.deepEqual(result, compare(manual))
  assert.ok(result.find((r) => r[0] === 0)[1] < a.total)
  assert.ok(result.find((r) => r[0] === 1)[1] > a.total)
})
