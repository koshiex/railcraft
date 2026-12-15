// npm run verify:attacks -- /path/to/ExcelOutput+TextMap [--write]
// Restrict the local snapshot to numerical parameters and names actually
// needed by the scheduler. Check the original ID links on every refresh.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { initialAVRatio, table, revision } from './excel.mjs'
import { retinues } from '../shared/retinue.js'
import { plans, stepsOf } from '../shared/enemy-plans.js'

const [monsters, templates, levels, skills, ru0, ru1] = await Promise.all(
  [
    'MonsterConfig',
    'MonsterTemplateConfig',
    'HardLevelGroup',
    'MonsterSkillConfig',
    'TextMapRU_0',
    'TextMapRU_1',
  ].map(table),
)
const by = (list, key) => new Map(list.map((x) => [x[key], x]))
const ids = by(monsters, 'MonsterID')
const bases = by(templates, 'MonsterTemplateID')
const moves = by(skills, 'SkillID')
const coefficients = (group) =>
  levels.filter((x) => x.HardLevelGroup === group).sort((x, y) => x.Level - y.Level)
const normal = coefficients(1)
const hall = coefficients(3)
assert.deepEqual(
  normal.map((x) => x.Level),
  Array.from({ length: 100 }, (_, i) => i + 1),
)
assert.deepEqual(
  hall.map((x) => x.Level),
  [...normal.map((x) => x.Level), 120],
)
for (const x of [...normal, ...hall]) {
  const expected = x.Level === 120 ? 0.5 : Math.max(0, x.Level - 50) / 125
  assert.ok(Math.abs((x.StatusProbability?.Value ?? 0) - expected) < 0.000001)
  if (x.Level <= 80) assert.equal(x.AttackRatio.Value, normal[x.Level - 1].AttackRatio.Value)
  if (x.Level <= 100) {
    const peer = normal[x.Level - 1]
    assert.equal(x.SpeedRatio.Value, peer.SpeedRatio.Value)
    assert.equal(x.StatusResistance?.Value, peer.StatusResistance?.Value)
  }
}
const data = {
  revision,
  normal: normal.map((x) => x.AttackRatio.Value),
  hallAfter80: hall.slice(80).map((x) => x.AttackRatio.Value),
  hp: normal.map((x) => x.HPRatio.Value),
  hallHp: hall.map((x) => x.HPRatio.Value),
  speed: hall.map((x) => x.SpeedRatio.Value),
  effectRes: hall.map((x) => Math.round(1000 * (x.StatusResistance?.Value ?? 0)) / 1000),
  units: {},
  skills: {},
  triggers: {},
}
const support = new Set(Object.values(retinues).flatMap((f) => f.pool))
for (const [k, v] of Object.entries(retinues))
  for (const id of v.pool) {
    const owner = ids.get(Number(k))
    if (owner.SummonIDList.includes(id)) continue
    if (v.kind === 'joy') {
      const key = 'SummonID' + (id - 5023010)
      assert.ok(
        owner.CustomValues.some((x) => Object.values(x).includes(key) && Object.values(x).includes(id)),
        k + ' → ' + id,
      )
      continue
    }
    // Some summons choose variants in CustomValues (SummonID_N) and list
    // only the base template in SummonIDList.
    assert.ok(
      owner.SummonIDList.includes(ids.get(id).MonsterTemplateID) &&
        owner.CustomValues.some(
          (x) => Object.values(x).some((v) => /^SummonID_\d+$/.test(v)) && Object.values(x).includes(id),
        ),
      k + ' → ' + id,
    )
  }
const monstersToCheck = new Set([
  ...Object.keys(plans).map(Number),
  ...support,
  ...Object.keys(retinues).map(Number),
  3025010,
  8015020,
  3024020,
  3024030,
  4014012,
  4014020,
  4012060,
  8022012,
])
for (const code of monstersToCheck) {
  const npc = ids.get(code)
  const base = bases.get(npc.MonsterTemplateID)
  const attack = base.AttackBase.Value * (npc.AttackModifyRatio?.Value ?? 1)
  assert.ok(attack > 0, String(code))
  assert.equal(base.StatusProbabilityBase?.Value ?? 0, 0, String(code))
  const hash = npc.MonsterName.Hash
  const name = ru0[hash] ?? ru1[hash]
  assert.ok(name, String(code))
  const unit = (data.units[code] = { name, base: Math.round(attack * 1e10) / 1e10 })
  if (plans[code] || support.has(code) || retinues[code]) {
    const stat = (k) =>
      base[k + 'Base'].Value * (npc[k + 'ModifyRatio']?.Value ?? 1) + (npc[k + 'ModifyValue']?.Value ?? 0)
    unit.hpBase = stat('HP')
    if (plans[code] || support.has(code)) {
      if (!base.SpeedBase) assert.ok(Object.values(retinues).some((t) => t.reactive && t.pool.includes(code)))
      unit.speedBase = base.SpeedBase ? stat('Speed') : 0
      unit.toughness = stat('Stance') / 3
      unit.resBase = base.StatusResistanceBase?.Value ?? 0
      unit.weak = npc.StanceWeakList
      unit.res = Object.fromEntries(npc.DamageTypeResistance.map((r) => [r.DamageType, r.Value.Value]))
      unit.resist = Object.fromEntries(npc.DebuffResist.map((r) => [r.Key, r.Value.Value]))
      unit.elite = !base.Rank.startsWith('Minion')
      if (base.Rank.endsWith('Boss')) unit.boss = true
      const delay = initialAVRatio(base)
      if (delay !== 1) unit.initialAVRatio = delay
    }
  }
}
function recordSkill(source, key, label) {
  const move = moves.get(key)
  assert.ok(source.SkillList.includes(key), source.MonsterID + ' → ' + key)
  const hash = move.SkillName?.Hash
  const name = label ?? (ru0[hash] ?? ru1[hash])?.replaceAll(/<[^>]+>/g, '')
  assert.ok(name, String(key))
  const params = move.ParamList.map((p) => p.Value)
  const energy = move.SPHitBase?.Value ?? 0
  const delay = move.DelayRatio?.Value ?? 1
  data.skills[key] = { name, energy, params, ...(delay !== 1 ? { delay } : {}) }
  return data.skills[key]
}
for (const [code, plan] of Object.entries(plans)) {
  const npc = ids.get(Number(code))
  for (const action of [...stepsOf(plan), ...(plan.passives ?? [])]) {
    if (action.source) assert.ok(retinues[code].pool.includes(action.source))
    const source = action.source ? ids.get(action.source) : npc
    const move = recordSkill(source, action.id, action.name)
    // Several non-damaging skills carry a nominal SPHitBase but have no
    // damage task. Their receipts must not include direct hit energy.
    if (!['prepare', 'aim'].includes(action.target))
      assert.ok(move.params.length || action.scale, String(action.id))
  }
}
// These bosses have individual state machines. Their AI references
// SkillXX, which is not always the suffix of the entry in MonsterSkillConfig.
for (const [code, slots] of Object.entries({
  3024020: [1, 2, 3, 5],
  3024030: [1, 2, 3, 5, 6],
  8022012: [1],
  4014012: [5, 6, 11, 12, 13, 14],
  4014020: [3],
})) {
  const npc = ids.get(Number(code))
  const map = (data.triggers[code] = {})
  for (const slot of slots) {
    const trigger = 'Skill' + String(slot).padStart(2, '0')
    const keys = npc.SkillList.filter((k) => moves.get(k).SkillTriggerKey === trigger)
    assert.equal(keys.length, 1, code + ' → ' + trigger)
    map[slot] = keys[0]
    recordSkill(npc, keys[0])
  }
}
const file = new URL('../shared/enemy-skills.json', import.meta.url)
if (process.argv.includes('--write')) await writeFile(file, JSON.stringify(data) + '\n')
assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), data)
if (!process.argv.includes('--write')) {
  // Exercise the same endpoint of the configuration pipeline the editor uses.
  // Reconstruct expected stats directly from source tables. In particular the
  // StanceModifyValue on 403202003 is additive, not a level multiplier.
  const { opponentProfile } = await import('../shared/opponent-profile.js')
  const { attackStrength, effectHitRate } = await import('../shared/attacks.js')
  const { defenseRegion } = await import('../vendor/engine2/formula.js')
  const rows = [...normal, ...hall]
  let profiles = 0
  for (const attackId of Object.keys(plans).map(Number)) {
    const npc = ids.get(attackId)
    const template = bases.get(npc.MonsterTemplateID)
    for (const row of rows) {
      const level = row.Level
      const attackGroup = row.HardLevelGroup === 3 ? 'hall' : undefined
      const label = [attackId, row.HardLevelGroup, level].join(' / ')
      const stat = (k) =>
        (template[k + 'Base']?.Value ?? 0) *
          (npc[k + 'ModifyRatio']?.Value ?? 1) *
          (row[k + 'Ratio']?.Value ?? 1) +
        (npc[k + 'ModifyValue']?.Value ?? 0)
      const actual = opponentProfile({ level, attackGroup, attackId })
      const near = (field, observed, expected) =>
        assert.ok(
          Math.abs(observed - expected) < 1e-6,
          label + ' · ' + field + ' · ' + observed + ' ≠ ' + expected,
        )
      near('ATK', attackStrength(actual), stat('Attack'))
      near('SPD', actual.spd, stat('Speed'))
      near(
        'AV',
        ((actual.initialAVRatio ?? 1) * 10000) / actual.spd,
        (initialAVRatio(template) * 10000) / stat('Speed'),
      )
      near('HP', actual.maxHp, Math.round(stat('HP')))
      near('Stance', actual.toughness, stat('Stance') / 3)
      near('Effect RES', actual.effectRes, stat('StatusResistance') + (row.StatusResistance?.Value ?? 0))
      near(
        'EHR',
        effectHitRate(level, attackGroup),
        stat('StatusProbability') + (row.StatusProbability?.Value ?? 0),
      )
      near('DEF', defenseRegion(80, level), 1000 / (1000 + stat('Defence')))
      profiles++
    }
  }
  console.log({ profiles })
}
console.log(
  'Проверены 100 обычных уровней, 101 уровень Зала, ' +
    Object.keys(plans).length +
    ' сценариев, приёмов — ' +
    Object.keys(data.skills).length +
    ' · ' +
    revision,
)
