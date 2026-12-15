// Checks the effective skills selected by the simulator, not just their source arrays.
// The spreadsheet rank list, node levels, and base coefficients are independent
// of defaultMember, skillLevel and the patched character kits.
import assert from 'node:assert/strict'
import { hasNovaflare } from '../shared/progression.js'
import { affinities } from '../shared/affinitive.js'
import { ability, revision, table } from './excel.mjs'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import { buildContext } from '../vendor/engine2/sim.js'
import { makeMember } from '../server/catalog.js'

async function rows(name) {
  return (await Promise.all([table(name), table(name + 'LD')])).flat()
}
const [trees, skills, ranks] = await Promise.all(
  ['AvatarSkillTreeConfig', 'AvatarSkillConfig', 'AvatarRankConfig'].map(rows),
)
// Monster modifiers such as Nikador's Glory listen to the skill trigger,
// including enhanced skills. The name or damage classification alone is insufficient.
const attackTypes = new Map(skills.filter((s) => s.Level === 1).map((s) => [s.SkillID, s.AttackType]))
const enhancedSkills = Object.values(DATA.characters).flatMap((c) =>
  c.skills.filter((s) => s.slot === 'enhancedSkill'),
)
assert.equal(enhancedSkills.length, 19)
for (const s of enhancedSkills) assert.equal(attackTypes.get(Number(s.id)), 'BPSkill', s.id)

const rankRows = new Map(ranks.map((x) => [x.RankID, x]))
const nodes = new Map(trees.filter((t) => t.Level === 1).map((t) => [t.PointID, t]))
const skillRows = new Map(skills.map((s) => [s.SkillID + '-' + s.Level, s.ParamList.map((t) => t.Value)]))
const names = ['', 'basic', 'skill', 'ult', 'talent']
const ids = Object.keys(DATA.characters)
assert.equal(ids.length, 99)
const comparable = new Set()
const auxiliary = new Set(),
  noParams = new Set()
let checks = 0,
  total = 0,
  primary = 0,
  novaflare = 0,
  indirect = 0

// Some sub-skills are implemented by splitting a parent attack. Cross-check
// those derived numbers against the sub-skills too. They are not additional
// casts, so report how many such comparisons were done separately.
function part(unit, id) {
  const u = unit.skills.ult.params
  const b = unit.skills.enhancedBasic?.params
  switch (id) {
    case 122008:
    case 122009:
      // The same total applies to either choice with the matching break
      // state. Compare the sum in the caller instead of each summand.
      return [u[4]]
    case 122014:
      return u.slice(0, 4)
    case 130814:
    case 130815:
    case 130816:
      return u.slice(0, 3)
    case 130817:
      return [u[2]]
    case 131710:
      return b.slice(0, 2)
    case 131712:
      return [b[2]]
    case 131718:
      return b
    case 141514:
      return [u[3]]
    case 150310:
      return b.slice(0, 4)
    case 151008:
      return [u[0], u[1], u[7]]
    case 151009:
      return [u[2], u[3], u[4]]
    case 151014:
      return [u[5], u[6]]
    case 800108:
    case 800208:
      return [u[0]]
    case 800109:
    case 800209:
      return u.slice(1)
    default:
      assert.fail('Unmapped skill ' + id)
  }
}

function inBattle(unit, id) {
  const s = Object.values(unit.skills).find((t) => Number(t.id) === id)
  if (s && s.slot !== 'other') return s.params
  switch (id) {
    case 130214: // Argenti, full ultimate
    case 150805:
    case 150905:
      return s.params
    case 140805:
      return unit.ch.transformed
    case 150714:
      return [unit.ch.tenax.mult]
    case 151022:
      return unit.ch.assist.params
    case 151025:
      return unit.ch.verdict
    case 151026:
      return unit.ch.decimation
  }
}

// Express the external values in the representation used by the battle
// context. Some eidolons modify base coefficients directly. Other buffs
// are applied downstream by the combat loop and never enter this check.
function expectedParams(id, rank, level) {
  const raw = skillRows.get(id + '-' + level)
  assert.ok(raw, 'Missing coefficient row ' + id + ' L' + level)
  const p = [...raw]
  const rankValue = (k, i = 0) => rankRows.get(Math.floor(id / 100) * 100 + k).Param[i].Value
  switch (id) {
    case 110802:
      if (rank >= 1) p[0] += rankValue(1)
      break
    case 122008:
    case 122009:
      return [p[0] + p[1]]
    case 120203:
      if (rank >= 6) p[0] += rankValue(6)
      break
    case 121804:
      if (rank >= 2) p[5] += rankValue(2)
      break
    case 122003: {
      // Six chosen subattacks plus the finisher. Take the actual subattack
      // pair instead of deriving the coefficient from the aggregate ceiling.
      const [hit, extra] = skillRows.get('122008-' + level)
      const factor = (i) => (rank >= 1 ? 1 + rankValue(1) * Math.min(i, rankValue(1, 1)) : 1)
      for (let i = 0; i < p[2]; i++) p.push((hit + extra) * factor(i))
      p.push(p[0] * factor(p[2]))
      break
    }
    case 122004:
      if (rank >= 6) p[0] += rankValue(6, 1)
      break
    case 122304:
      if (rank >= 6) p[2] += rankValue(6)
      break
    case 140411:
      if (rank >= 1) p[0] += rankValue(1)
      break
    case 141203:
      if (rank >= 4) p[0] += rankValue(4)
      break
    case 141303:
      p[0] *= 0.5
      break // Evey's initial HP compared with Evernight's
    case 1100503:
      if (rank >= 6) {
        p[2] += rankValue(6, 1)
        p[3] += rankValue(6)
      }
      break
    case 1120503:
      if (rank >= 1) p[4] += rankValue(1)
      break
    // Sparkle E4 lists +1 in the text. Rank Param is empty.
    case 1130603:
      if (rank >= 4) p[1]++
      break
    case 1130604:
      if (rank >= 4) p[2]++
      break
    case 1130704:
      if (rank >= 6) p[7] += rankValue(6, 3)
      break
    case 1131009:
      // Firefly E+ uses literal 25% HP and 2-turn implant in the new
      // description. The old engine reads those literals from slots 2–3.
      assert.deepEqual([p[2], p[3], p[7]], [0, 0, 0])
      p[2] = 0.25
      p[3] = 2
      p.pop()
      break
  }
  return p
}

const enhancedRows = await table('AvatarConfigEnhanced')
assert.equal(enhancedRows.length, 10)
const enhancedIds = new Set(
  enhancedRows.map((row) => {
    assert.equal(row.EnhancedID, 1)
    return String(row.AvatarID)
  }),
)
for (const charId of ids) {
  const upgraded = nodes.has((10000 + Number(charId)) * 1000 + 1)
  const source = Number(charId) + (upgraded ? 10000 : 0)
  assert.equal(upgraded, enhancedIds.has(charId), charId)
  assert.equal(hasNovaflare(charId), upgraded, charId)
  if (upgraded) novaflare++
  const template = makeMember(charId)
  for (let n = 1; n <= 4; n++) {
    const node = nodes.get(source * 1000 + n)
    assert.equal(String(node.AvatarID), charId)
    const [parent] = node.LevelUpSkillID
    assert.equal(parent, source * 100 + n)
    for (let rank = 0; rank <= 6; rank++) {
      const bonuses = [3, 5]
        .filter((k) => k <= rank)
        .map((k) => rankRows.get(source * 100 + k).SkillAddLevelList)
      for (let lv = 1; lv <= node.MaxLevel; lv++) {
        const member = {
          ...template,
          eidolon: rank,
          skillLevels: { ...template.skillLevels, [names[n]]: lv },
        }
        const [unit] = buildContext(DATA, { team: [member] }, OVERRIDES).members
        for (const sid of node.LevelUpSkillID) {
          const local = sid % 1000000
          let actual = inBattle(unit, local)
          if (sid === parent) {
            assert.ok(actual, 'Missing primary skill ' + sid)
            primary++
          }
          // Pearl's enhanced attacks inherit the Basic node. Only the
          // parent appears on the E3 record. See test/elation-team.test.js.
          const level =
            lv +
            bonuses.reduce((a, b) => a + (b[sid] ?? ([150308, 150310].includes(sid) ? b[parent] : 0) ?? 0), 0)
          const expected = expectedParams(sid, rank, level)
          if (actual) comparable.add(sid)
          else if ([150610, 150612, 150618].includes(sid)) {
            assert.deepEqual(expected, [])
            noParams.add(sid)
            continue
          } else {
            auxiliary.add(sid)
            actual = part(unit, sid)
            indirect++
          }
          const label = sid + ' E' + rank + ' L' + lv + ' → ' + level
          assert.equal(actual.length, expected.length, label)
          for (const [i, v] of actual.entries()) {
            assert.ok(
              Math.abs(v - expected[i]) < 1e-7 * Math.max(1, Math.abs(expected[i])),
              label + ' #' + i + ' ' + v + ' vs ' + expected[i],
            )
            total++
          }
          checks++
        }
      }
    }
  }
}
// The table keys below are specific to the pinned data revision.
const ex = await table('AvatarExRankConfig')
assert.equal(ex.length, Object.keys(affinities).length)
for (const { ACCJKGEKHKP: id, PHFMCACHFIJ: rank, NNACKOBKFGE: params } of ex) {
  assert.equal(affinities[id].id, rank)
  assert.deepEqual(
    affinities[id].params,
    params.map((x) => x.Value),
  )
}
// The data table contains the multipliers, but the sequence of hits,
// toughness, action type and restored Energy live in the battle scripts.
const phase = async (name) => {
  const a = await ability(name)
  const phase = a.AbilityList.find((x) => /ExRank01_Insert_?Phase02$/.test(x.Name))
  assert.ok(phase, name)
  return phase.OnStart
}
const [jy, dh, ach] = await Promise.all(['JingYuan', 'DanHengIL', 'Acheron'].map(phase))
const step = (list, name) => list.find((x) => x.$type === 'RPG.GameCore.' + name)
const value = (x) => x?.FixedValue?.Value
const property = (list) => step(list, 'DamageByAttackProperty').AttackProperty
const loop = (list) => step(list, 'LoopExecuteTaskList')
assert.deepEqual(Object.keys(step(jy, 'AddModifier').DynamicValues).sort(), [
  'MDF_DamageAddedRatio',
  'MDF_SkillAddInsertCount',
  'MDF_UltraAddInsertCount',
])
const dragon = affinities[1213],
  lightning = affinities[1308]
for (const [list, attack, as] of [
  [dh, dragon, 'Normal'],
  [ach, lightning, 'Ultra'],
]) {
  const regard = step(list, 'AddRegardAsAttackType')
  assert.equal(regard.OriginalAttackType, 'Insert')
  assert.equal(regard.RegardAttackType, as)
  assert.equal(step(list, 'DamageByAttackProperty').TargetType.Alias, 'AllEnemy')
  assert.equal(value(property(list).StanceValue), attack.stance)
}
const repeated = property(loop(dh).TaskList)
assert.equal(value(repeated.StanceValue), dragon.stance)
assert.deepEqual(dragon.split, [
  ...Array(value(loop(dh).MaxLoopCount)).fill(value(repeated.HitSplitRatio)),
  value(property(dh).HitSplitRatio),
])
assert.equal(value(step(dh, 'ModifySPNew').AddValue), dragon.energy)
assert.equal(lightning.bounces, value(loop(ach).MaxLoopCount))
const bounce = step(loop(ach).TaskList, 'IncludeTaskListTemplate')
assert.equal(bounce.Name, 'Bounce_SelectTarget')
assert.equal(property(bounce.TemplateParamSequences.ParamTaskList.TaskList).StanceValue, undefined)
assert.equal(novaflare, 10)
assert.equal(primary, 99 * (6 + 10 + 10 + 10) * 7)
assert.equal(comparable.size, 444)
assert.equal(auxiliary.size, 19)
console.log({
  revision,
  forms: ids.length,
  novaflare,
  affinitive: ex.length,
  skills: comparable.size,
  subskills: auxiliary.size,
  enhancedSkills: enhancedSkills.length,
  checks,
  primary,
  indirect,
  coefficients: total,
  noCoefficients: [...noParams],
})
