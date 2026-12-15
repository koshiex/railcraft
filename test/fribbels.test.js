import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { run, rank } from '../server/model.js'
import { parseInventory, projectSpeed } from '../shared/inventory.js'
import { fromInventory } from '../web/domain.ts'
import { fileEquipment } from '../web/scan.ts'
import { partyDefaults, partySearch } from '../web/exchange.ts'
import { scanTeams } from '../web/floor-teams.ts'
import { save } from '../test-support/fribbels.js'
const read = (file) => parseInventory(file, catalog)
const compile = (inv, id = '1212') => fromInventory(inv, catalog, makeMember(id))
test('Fribbels v4.8 structure uses the active 4.7 kit, legal rolls, traces and configured cones only', () => {
  const raw = save()
  raw.userKey = 'private data'
  raw.relics[0].augmentedStats = { HP: 999 }
  raw.relics[0].previewSubstats = [{ stat: 'ATK%', value: 99 }]
  const a = read(JSON.stringify(raw))
  assert.equal(a.origin, 'fribbels')
  assert.equal(a.items.length, 6)
  assert.equal(a.skipped, 0)
  assert.equal(
    a.items.every((x) => x.locked),
    true,
  )
  assert.equal(a.characters[0].charId, '1212')
  assert.deepEqual(a.characters[0].inactiveTraces, [2])
  assert.equal(a.cones.length, 0)
  assert.equal(a.speedBounds, undefined)
  assert.equal(a.items[0].subStats.critRate, 0.08748)
  assert.equal(a.items[3].main, 'spd')
  assert.equal(a.items[5].level, 12)
  assert.equal(JSON.stringify(a).includes('private data'), false)
  const m = compile(a)
  assert.equal(m.eidolon, 1)
  assert.deepEqual(m.lightcone, { id: '23014', superimposition: 1 })
  assert.equal(m.coneSource, undefined)
  const p = { ...presets[0].profile, team: [m] }
  assert.deepEqual(fileEquipment(catalog, p, 0, a).member, m)
  assert.equal(scanTeams(catalog, a).available[0].lightcone.id, '23014')
  assert.ok(run(p).total > 0)
  assert.equal(run(p).total, rank(p, 0, [m]).rows[0].total)
})
test('only unverified integers get the full legal SPD range. Approximate rolls cannot narrow it', () => {
  const file = save()
  const x = file.relics[0]
  x.verified = false
  x.initialRolls = 3
  x.substats[0].rolls = { low: 0, mid: 0, high: 6 }
  const a = read(file)
  assert.deepEqual(
    a.speedBounds.rows[0].values.map((v) => v.spd),
    [2, 2.3, 2.6],
  )
  assert.equal(projectSpeed(a, 'high').items[0].subStats.spd, 2.6)
  assert.equal(a.items[0].subStats.spd, 2)
  assert.equal(a.audit.initialRollsDisagree, 1)
  x.verified = true
  assert.equal(read(file).items.length, 5)
})
test('disputed owners, version collisions and impossible affixes never reach the borrowing pool', () => {
  for (const [mutate, n] of [
    [(r) => r.relics.push({ ...r.relics[0], equippedBy: null }), 5],
    [(r) => r.relics.push({ ...r.relics[0], id: 'other' }), 5],
    [(r) => (r.relics[0].equippedBy = '1102'), 5],
    [(r) => (r.relics[0].equippedBy = ''), 5],
    [(r) => (r.relics[0].equippedBy = '1212b2'), 5],
    [(r) => r.characters.push({ id: '1212', form: { characterId: '1212', characterEidolon: 0 } }), 0],
    [(r) => (r.relics[0].substats[0] = { stat: 'DEF', value: 21.5921488 }), 5],
    [(r) => (r.relics[0].substats[0].addedRolls = 1), 5],
    [(r) => (r.relics[0].substats[1].value = '8.748'), 5],
    [(r) => (r.relics[0].enhance = 3), 5],
    [(r) => (r.relics[0].main.stat = 'SPD'), 5],
    [(r) => (r.relics[0].set = 'Rutilant Arena'), 5],
    [(r) => (r.relics[0].substats[0].stat = '__proto__'), 5],
    [(r) => (r.relics[0].verified = 'false'), 5],
  ]) {
    const file = save()
    mutate(file)
    const a = read(file)
    assert.equal(a.items.length, n, mutate.toString())
    assert.equal(
      Object.values(a.dropped).reduce((n, x) => n + x, 0),
      a.skipped,
    )
    assert.ok(a.skipped)
  }
})
test('legacy object references and no version are supported, stale form, level and main fields are disclosed', () => {
  const f = save(['1102'])
  delete f.version
  const char = f.characters[0]
  char.equipped.Head = { ...f.relics[0] }
  Object.assign(char.form, { characterLevel: 70, lightConeLevel: 60, characterEx: 1 })
  Object.assign(f.relics[0].main, { value: 0 })
  Object.assign(f.relics[4].main, { stat: 'Lightning DMG Boost' })
  const a = read(f)
  assert.equal(a.items.length, 6)
  assert.equal(a.items[4].main, 'dmgBonus_Thunder')
  for (const code of [
    'heroSetTo80',
    'coneSetTo80',
    'mainRecomputed',
    'oldFormUsesCurrentKit',
    'unsupportedEx',
  ])
    assert.ok(a.audit[code], code)
  assert.equal(
    a.warnings.some((w) => w.includes('80')),
    true,
  )
  assert.equal(compile(a, '1102').level, undefined)
})
test('when using Fribbels for party search, only relics can move. Two identical configured cones are valid', () => {
  const raw = save(['1212b1', '1205b1'])
  raw.relics[6].set = 'Thief of Shooting Meteor'
  const a = read(raw)
  const p = { ...presets[0].profile, team: ['1212', '1205'].map((id) => compile(a, id)) }
  assert.equal(a.items.length, 12)
  assert.ok(run(p).total > 0)
  const opts = { ...partyDefaults(p), source: 'inventory', locked: true, taken: true }
  const got = partySearch(catalog, p, opts, a)
  assert.equal(got.error, '')
  // Unchanged team is scored separately. Exactly one other assignment exists.
  assert.equal(got.variants.length, 1)
  assert.equal(got.variants[0].team[0].relics.items[0].id, raw.relics[6].id)
  assert.equal(got.coneCount, 1)
  assert.ok(got.variants.every((v) => v.team.every((m) => m.lightcone.id === '23014' && !m.coneSource)))
})
test('unknown file sources, malformed IDs and embedded scanner wrappers never bypass import checks', () => {
  const f = save()
  assert.throws(() => read({ ...f, source: 'untrusted' }))
  assert.throws(() => read({ ...f, fileType: 'other' }))
  assert.throws(() => read({ ...f, relics: Array(10001).fill(f.relics[0]) }))
  assert.throws(() => read({ ...f, characters: Array(501).fill(f.characters[0]) }))
  const old = f.relics[0]
  old.id = f.characters[0].equipped.Head = 'not for api'
  f.relics[1].id = f.characters[0].equipped.Hands = 'frib_1'
  const a = read(f)
  assert.equal(a.items.length, 6)
  assert.equal(new Set(a.items.map((x) => x.id)).size, 6)
  assert.equal(JSON.stringify(a).includes('not for api'), false)
})

test('replacing the speed projection on an unverified artifact cannot create a second copy', async () => {
  const { scanCandidates, defaults } = await import('../web/scan.ts')
  const { scenarioPlan, resolvePair } = await import('../web/sensitivity.ts')
  const f = save()
  f.relics[0].verified = false
  const low = read(f),
    high = projectSpeed(low, 'high')
  for (const [old, current] of [
    [low, high],
    [high, low],
  ]) {
    const p = { ...presets[0].profile, team: [compile(old)] }
    const file = structuredClone(current)
    file.items[0].id = 'moved'
    const out = scanCandidates(catalog, p, 0, file, defaults, [])
    assert.equal(out.total, 1)
    assert.equal(out.variants.length, 0)
    const load = fileEquipment(catalog, p, 0, file)
    assert.equal(load.retained, 1)
    assert.deepEqual(load.member.relics.items, p.team[0].relics.items)
    const plan = scenarioPlan(p, 0, load.member, file, 16)
    assert.equal(plan.scenarios.length, 3)
    assert.ok(plan.variables[0].inBase && plan.variables[0].inSwap)
    for (const scenario of plan.scenarios) {
      const { profile, variant } = resolvePair(p, 0, load.member, plan, scenario)
      assert.deepEqual(variant.relics, profile.team[0].relics)
    }
    const backup = { ...file.items[0], id: 'second', owner: null, locked: false }
    file.items.push(backup)
    const next = scanCandidates(catalog, p, 0, file, defaults, [])
    assert.equal(next.total, 2)
    assert.equal(next.variants.length, 1)
    assert.equal(next.variants[0].m.relics.items[0].id, 'second')
    assert.equal(p.team[0].relics.items[0].subStats.spd, old.items[0].subStats.spd)
  }
})

test('a simulated item in a pinned slot remains fixed while a different slot is exchanged', () => {
  for (const source of ['sim', 'hand']) {
    const a = read(save(['1212b1', '1205b1']))
    a.items.push({ ...a.items[0], locked: false, owner: null, id: 'spare' })
    const p = { ...presets[0].profile, team: ['1212', '1205'].map((id) => compile(a, id)) }
    const boots = (p.team[0].relics.items[3] = {
      ...a.items[3],
      id: source + '-boots',
      owner: null,
      locked: false,
    })
    const opts = { ...partyDefaults(p), source: 'inventory', locked: true, cones: false }
    for (const taken of [false, true]) {
      const got = partySearch(catalog, p, { ...opts, taken }, a)
      assert.equal(got.variants.length, taken ? 5 : 2)
      for (const row of got.variants) {
        assert.deepEqual(row.team[0].relics.items[3], boots)
        assert.notEqual(row.team[1].relics.items[3].id, boots.id)
      }
    }
  }
})

test('updating all characters from a file preserves tactics and the encounter, never a partial outfit', async () => {
  const { refreshedTeam } = await import('../web/domain.ts')
  const f = save(['1212b1', '1205b1'])
  f.relics[0].verified = false
  const low = read(f)
  const p = { ...presets[0].profile, team: ['1205', '1212'].map((id) => compile(low, id)) }
  p.team[0].policy = { ...p.team[0].policy, buffTarget: '1212', mode: 'basicOnly' }
  p.team[0].statOverrides = { spd: 180 }
  p.team[1].policy = { ...p.team[1].policy, ultMode: 'off' }
  const before = structuredClone(p)
  f.characters[0].form.lightConeSuperimposition = 3
  f.characters[1].form.characterEidolon = 5
  const high = projectSpeed(read(f), 'high')
  const team = refreshedTeam(high, catalog, p)
  assert.deepEqual(
    team.map((m) => m.charId),
    ['1205', '1212'],
  )
  assert.equal(team[0].eidolon, 5)
  assert.deepEqual(team[0].statOverrides, {})
  assert.equal(team[1].lightcone.superimposition, 3)
  assert.equal(team[1].relics.items[0].subStats.spd, 2.6)
  assert.deepEqual(
    team.map((m) => m.policy),
    p.team.map((m) => m.policy),
  )
  assert.ok(run({ ...p, team }).total > 0)
  assert.equal(refreshedTeam({ ...high, items: high.items.slice(1) }, catalog, p), undefined)
  assert.equal(refreshedTeam({ ...high, characters: high.characters.slice(1) }, catalog, p), undefined)
  assert.deepEqual(before, p)
})
