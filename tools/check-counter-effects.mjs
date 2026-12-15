// The 4.7 skill tables alone do not say which enemy receives a counter,
// which attack grants half energy or when the DoT ticks. Check the scripts.
import assert from 'node:assert/strict'
import { ability, readTable } from './excel.mjs'
import { DATA } from '../vendor/engine2/index.js'

function tasks(source, name) {
  const result = []
  function visit(value) {
    if (!value || typeof value !== 'object') return
    if (value.$type === 'RPG.GameCore.' + name) result.push(value)
    for (const child of Object.values(value)) visit(child)
  }
  visit(source)
  return result
}
const monster = (key) => readTable('Monster_' + key + '_Ability', undefined, 'Config/ConfigAbility/Monster/')
const phase = (data, suffix) => data.AbilityList.find((a) => a.Name.endsWith('_' + suffix))
const strikes = (source) => tasks(source, 'DamageByAttackProperty')
const fixed = (v) => v?.FixedValue.Value
const talent = (id) => DATA.characters[id].skills.find((s) => s.slot === 'talent')

export async function checkCounters(equipment) {
  const trend = equipment.AbilityList.find((t) => t.Name === 'Ability21016').Modifiers.MEquip_21016_Main
  const incoming = trend._CallbackList.find((t) => t.Event === 'OnAfterBeingAttacked')
  const [burn] = tasks(incoming, 'AddModifier')
  assert.equal(burn.TargetType.Alias, 'ParamEntity')
  assert.equal(burn.ModifierName.Value, 'MCommon_DOT_Burn')
  assert.ok(burn.DynamicValues.Modifier_Burn_DamagePercentage_Defence)
  const [boss, sting, swarm, yunli, config, clara] = await Promise.all([
    monster('W3_Sam_01'),
    monster('SW_Minion01_00'),
    monster('SW_Boss_00'),
    ability('Yunli'),
    readTable('Avatar_Yunli_00_Config', undefined, 'Config/ConfigCharacter/Avatar/'),
    ability('Klara'),
  ])
  const [minion, caster] = tasks(boss, 'TeamAction')
  assert.equal(minion.ActionName, 'Sam01Command')
  assert.equal(caster.ActionName, 'Sam01CommandCaster')
  assert.equal(minion.TargetPredicate.ModifierName.Value, 'MMonster_W3_Sam_01_Skill04Target')
  assert.equal(minion.TargetPredicate.ModifierName.Value, caster.TargetPredicate.ModifierName.Value)
  assert.ok(!minion.TargetPredicate.Inverse)
  assert.ok(caster.TargetPredicate.Inverse)
  const skill = phase(sting, 'Skill01_Phase02')
  const status = 'Monster_SW_Boss_00_DOT_Poison'
  const apply = tasks(skill, 'AddModifier').find((t) => t.ModifierName.Value === status)
  assert.equal(apply.TargetType.Alias, 'AbilityTargetEntity')
  assert.equal(fixed(apply.Chance), 1)
  assert.equal(fixed(strikes(skill)[0].AttackProperty.SPHitRatio), 1)
  const dot = swarm.GlobalModifiers[status]
  assert.equal(dot.MaxLayer, 5)
  assert.equal(fixed(dot.LayerAddWhenStack), 1)
  assert.equal(dot.Stacking, 'Replace')
  assert.equal(dot.UseSnapshotEntity, true)
  assert.equal(dot.LifeStepMoment, 'ModifierPhase1End')
  const [tick] = strikes(dot._CallbackList.find((e) => e.Event === 'OnPhase1'))
  assert.equal(tick.AttackProperty.AttackType, 'DOT')
  assert.equal(tick.AttackProperty.DamageType.DamageType, 'Wind')
  assert.equal(tick.TargetType.Alias, 'ModifierOwnerEntity')

  const insert = phase(clara, 'PassiveSkill01_InsertAbility')
  const condition = tasks(insert, 'PredicateTaskList').find((t) => strikes(t).length)
  assert.equal(condition.Predicate.ModifierName.Value, 'MAvatar_Klara_00_PassiveATKCount')
  assert.deepEqual(
    strikes(condition.SuccessTaskList).map((d) => d.TargetType.Alias),
    ['AbilityTargetEntity', 'ParamEntity'],
  )
  assert.deepEqual(
    strikes(condition.FailedTaskList).map((d) => d.TargetType.Alias),
    ['AbilityTargetEntity'],
  )
  assert.deepEqual(
    [1107, 1001, 1221].map((id) => {
      const s = talent(id)
      return [s.toughness.main, s.toughness.adjacent, s.energyGain]
    }),
    [
      [30, 30, 5],
      [30, 0, 10],
      [30, 30, 10],
    ],
  )

  const parry = yunli.GlobalModifiers.MAvatar_Yunli_00_Blocking._CallbackList
  const afterSkill = parry.find((c) => c.Event === 'OnListenAfterSkillUse')
  assert.equal(tasks(afterSkill, 'ByTargetTeam')[0].Team, 'TeamDark')
  assert.equal(tasks(afterSkill, 'ByRankActivated').length, 1)
  assert.equal(tasks(afterSkill, 'TurnInsertAbility')[0].AbilityTarget.Alias, 'ParamEntity')
  const missed = parry.find((t) => t.Event === 'OnListenTurnPhase2Begin')
  for (const branch of [missed, phase(yunli, 'SkillMazeInLevel_Insert_Phase02')]) {
    const [choice] = tasks(branch, 'Retarget').filter((t) => t.TargetType.Alias === 'AllDarkTeam')
    assert.equal(choice.ByRandom, true)
    assert.equal(fixed(choice.MaxNumber), 1)
  }
  const attacks = config.SkillAbilityList.find((s) => s.Skill === 'SkillP01').AbilityList
  const normal = phase(yunli, 'Counter_Phase02')
  const slash = phase(yunli, 'Skill03_NormalCounter')
  const cull = phase(yunli, 'Skill03_SuperCounter')
  for (const action of [normal, slash, cull]) assert.ok(attacks.includes(action.Name))
  const [gain] = tasks(normal, 'ModifySPNew')
  assert.equal(fixed(gain.AddRatio) * talent(1221).energyGain, 5)
  const receive = tasks(yunli, 'ModifySPNew').find((t) => t.AddValue)
  const read = config.DynamicValues.Floats[receive.AddValue.PostfixExpr.DynamicHashes[0]].ReadInfo
  assert.deepEqual(read, { Type: 'SkillParam', TriggerKey: 'SkillP01', Index: 2 })
  assert.equal(talent(1221).params[9][read.Index], 15)
  assert.equal(fixed(strikes(slash)[0].AttackProperty.SPHitRatio), 1)
  const [repeat] = tasks(cull, 'LoopExecuteTaskListWithInterval')
  assert.equal(fixed(repeat.MaxLoopCount), 7)
  const hits = strikes(cull)
  const main = 'AbilityTargetEntity',
    near = 'AbilityTargetAdjoinEntity'
  assert.deepEqual(
    hits.map((t) => t.TargetType.Alias),
    [main, near, main, near, 'ParamEntity'],
  )
  assert.deepEqual(
    hits.slice(0, 4).map((t) => fixed(t.AttackProperty.HitSplitRatio)),
    [0.12, 0.12, 0.16, 0.16],
  )
  const expression = hits.at(-1).AttackProperty.StanceValue.PostfixExpr
  assert.deepEqual(expression.DynamicHashes, hits[0].AttackProperty.StanceValue.PostfixExpr.DynamicHashes)
  assert.equal(expression.FixedValues[0].Value, 0.25)
  return {
    stingStacks: dot.MaxLayer,
    ordinaryEnergy: fixed(gain.AddRatio) * talent(1221).energyGain,
    cullHits: fixed(repeat.MaxLoopCount) + 1,
  }
}
