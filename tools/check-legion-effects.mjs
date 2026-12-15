import assert from 'node:assert/strict'
import { readTable } from './excel.mjs'
import { checkCarrier } from './check-hearse-effects.mjs'

export async function checkLegion() {
  const key = 'Monster_W4_Nikadory_00_'
  const [scripts, config, ai, targets, common] = await Promise.all([
    readTable(key + 'Ability', undefined, 'Config/ConfigAbility/Monster/'),
    readTable(key + 'Config_WithHearse', undefined, 'Config/ConfigCharacter/Monster/'),
    readTable(key + 'AI', undefined, 'Config/ConfigAI/'),
    readTable('TargetAliasConfig', undefined, 'Config/GlobalConfig/'),
    readTable('GlobalModifier_Common_Specific', undefined, 'Config/ConfigGlobalModifier/'),
  ])
  const script = (name) => scripts.AbilityList.find((x) => x.Name === key + name).OnStart
  const modifier = (x) => x.ModifierName?.Value
  const paired = common.ModifierMap.OneMorePerTurn
  assert.ok(script('Passive01').some((x) => modifier(x) === 'OneMorePerTurn'))
  assert.equal(
    modifier(paired._CallbackList.find((x) => x.Event === 'OnPhase1').CallbackConfig[0]),
    'OneMore',
  )
  assert.equal(common.ModifierMap.OneMore.LifeStepMoment, 'ActionPhaseEnd')
  assert.equal(common.ModifierMap.OneMore.LifeTime, 1)
  // Only decisions guarded by WithHearse apply to 4014012 in 30127122.
  const decisions = ai.DecisionList.slice(0, 14)
  const tasks = (phase, flag) => {
    const decision = decisions.find((d) => {
      const [a, b, c] = d.ConsiderAxisList[0].Predicate.PredicateList
      return (
        a.CompareValue.FixedValue.Value === phase &&
        b.DynamicKey.Value === 'AIFlag' &&
        b.CompareValue.FixedValue.Value === flag &&
        modifier(c) === key + 'WithHearse'
      )
    })
    return decision.RootTask.TaskList
  }
  const cast = ([set, skill]) => [set.ResetValue.FixedValue.Value, skill.SkillName]
  assert.deepEqual(cast(tasks(1, 1)), [2, 'Skill12'])
  assert.deepEqual(cast(tasks(1, 2)), [3, 'Skill13'])
  assert.deepEqual(cast(tasks(1, 3)), [4, 'Skill14'])
  assert.deepEqual(cast(tasks(2, 1)), [2, 'Skill14'])
  for (const [phase, flag] of [
    [1, 4],
    [2, 2],
  ]) {
    const [choice] = tasks(phase, flag)
    assert.equal(modifier(choice.Predicate), 'OneMore')
    assert.deepEqual(cast(choice.SuccessTaskList), [flag, 'Skill12'])
    assert.deepEqual(cast(choice.FailedTaskList), [flag + 1, 'Skill05'])
  }
  // The read offsets matter: skills 13 and 14 use 03 and 04, respectively.
  const param = (x) => {
    const { TriggerKey, Index } = config.DynamicValues.Floats[x.PostfixExpr.DynamicHashes[0]].ReadInfo
    return [TriggerKey, Index]
  }
  const ordinary = (id) =>
    script('Skill' + id + '_Phase02')
      .filter((t) => modifier(t.Predicate ?? {}) === 'M' + key + 'FT_SpecialAction')
      .flatMap((t) => t.FailedTaskList)
  for (const [id, target, ref, splits] of [
    [12, 'AbilityTargetEntity', ['Skill12', 0], [0.4, 0.6]],
    [13, 'AllEnemy', ['Skill03', 1], [0.2, 0.2, 0.2, 0.2, 0.2]],
  ]) {
    const parts = ordinary(id).filter((x) => x.AttackProperty)
    assert.deepEqual(
      parts.map((x) => x.AttackProperty.HitSplitRatio.FixedValue.Value),
      splits,
    )
    for (const part of parts) {
      assert.equal(part.TargetType.Alias, target)
      assert.deepEqual(param(part.AttackProperty.DamagePercentage), ref)
      assert.equal(part.AttackProperty.SPHitRatio.FixedValue.Value, 1)
    }
  }
  const volley = script('Skill14_Phase02')
  assert.deepEqual(param(ordinary(14)[0].Value), ['Skill04', 0])
  const count = volley.find((x) => x.DynamicKey?.Value === 'Skill04Count')
  assert.deepEqual(param(count.Value), ['Skill04', 2])
  assert.equal(count.Value.PostfixExpr.OpCodes, 'AQAAAAMR')
  assert.deepEqual(count.Value.PostfixExpr.FixedValues, [{ Value: 1 }])
  const [first, more] = volley.filter((x) => x.$type.endsWith('.LoopExecuteTaskList'))
  assert.equal(first.MaxLoopCount.FixedValue.Value, 1)
  assert.equal(first.TaskList[0].TargetType.Alias, 'TauntOrRandomEnemy')
  assert.equal(targets.AliasDict.TauntOrRandomEnemy.Sequence[1].RandomByAggroWhenFail, false)
  const pick = more.TaskList[0]
  assert.equal(pick.TargetType.Alias, 'AllEnemy')
  assert.equal(pick.ByRandom, true)
  assert.equal(modifier(pick.Predicate), key + 'Skill04AlreadyAttack')
  assert.equal(pick.Predicate.Inverse, true)
  assert.equal(pick.FailedTaskList[0].TargetType.Alias, 'AllEnemy')
  assert.equal(pick.FailedTaskList[0].Predicate, undefined)
  for (const branch of [first.TaskList[0], pick]) {
    const [reset] = branch.TaskList
    const last = branch.TaskList.at(-1)
    assert.equal(reset.$type, 'RPG.GameCore.RemoveModifier')
    assert.equal(reset.TargetType.Alias, 'AllLightTeam')
    assert.equal(modifier(reset), key + 'Skill04AlreadyAttack')
    assert.equal(last.$type, 'RPG.GameCore.AddModifier')
    assert.equal(last.TargetType.Alias, 'ParamEntity')
    assert.equal(modifier(last), key + 'Skill04AlreadyAttack')
  }
  assert.deepEqual(cast(tasks(1, 5)), [6, 'Skill06'])
  assert.deepEqual(cast(tasks(1, 6)), [1, 'Skill11'])
  const [increment, release] = tasks(2, 3)
  assert.equal(increment.ResetValue.FixedValue.Value, 4)
  assert.equal(modifier(release.Predicate), key + 'UltraPrepare')
  assert.equal(release.SuccessTaskList[0].SkillName, 'Skill06')
  assert.equal(release.FailedTaskList[0].SkillName, 'Skill13')
  for (const [flag, whenFirst, whenLast, next] of [
    [4, 'Skill13', 'Skill11', 5],
    [6, 'Skill11', 'Skill13', 1],
  ]) {
    const [branch] = tasks(2, flag)
    assert.equal(modifier(branch.Predicate), 'OneMore')
    assert.deepEqual(cast(branch.SuccessTaskList), [flag, whenFirst])
    assert.deepEqual(cast(branch.FailedTaskList), [next, whenLast])
  }
  assert.deepEqual(cast(tasks(2, 5)), [6, 'Skill12'])
  const callback = (name, event) =>
    scripts.GlobalModifiers[key + name]._CallbackList.find((x) => x.Event === event).CallbackConfig
  const findMod = (list, name) => list.find((t) => modifier(t) === key + name)
  const damage = (x, alias, ref) => {
    assert.equal(x.TargetType.Alias, alias)
    assert.deepEqual(param(x.AttackProperty.DamagePercentage), ref)
    assert.equal(x.AttackProperty.SPHitRatio.FixedValue.Value, 1)
  }
  const blast = script('Skill11_Phase02').find((t) => t.OnProjectileHit).OnProjectileHit[0].FailedTaskList
  damage(blast[0], 'AbilityTargetEntity', ['Skill11', 0])
  damage(blast[1], 'AbilityTargetAdjoinEntity', ['Skill11', 1])
  const prepare = script('Skill05_Phase02')
  const titan = findMod(prepare, 'EnhanceShield')
  const charge = findMod(
    prepare.filter((t) => t.$type.endsWith('.AddModifier')),
    'Charge',
  )
  const glory = findMod(prepare, 'Brave')
  const impact = prepare.find((t) => t.FailedTaskList?.some((x) => x.AttackProperty))
  assert.ok(
    prepare.indexOf(titan) < prepare.indexOf(impact) && prepare.indexOf(impact) < prepare.indexOf(glory),
  )
  damage(impact.FailedTaskList[0], 'AllEnemy', ['Skill05', 0])
  assert.deepEqual(param(titan.MaxLayer), ['Skill05', 1])
  assert.deepEqual(param(titan.DynamicValues.MDF_DamageResistance_PerLayer), ['Skill05', 2])
  assert.deepEqual(param(glory.MaxLayer), ['PassiveSkill02', 1])
  assert.deepEqual(param(glory.DynamicValues.MDF_DamageUpRatio_PerLayer), ['PassiveSkill02', 0])
  assert.deepEqual(param(glory.DynamicValues.MDF_EnergyAddRatio), ['PassiveSkill02', 2])
  assert.deepEqual(param(charge.DynamicValues.MDF_DamageUpRatio), ['PassiveSkill02', 3])
  const stacks = callback('Brave', 'OnStack').filter((x) => x.Property)
  assert.deepEqual(
    stacks.map((x) => x.Property),
    ['AllDamageTypeAddedRatio', 'SPRatioBase'],
  )
  assert.ok(stacks.every((x) => x.PropertyValue.PostfixExpr.OpCodes === 'AQABAQQR'))
  const before = callback('Brave', 'OnBeforeSkillUse').find((x) => x.Predicate.SkillType === 'Skill')
  assert.ok(findMod(before.SuccessTaskList, 'Brave'))
  assert.ok(findMod(callback('Brave', 'OnUltraSkillPrepare'), 'Brave'))
  const passive = findMod(script('Passive01'), 'Passive').DynamicValues
  assert.deepEqual(param(passive.MDF_EnhanceSPAddedRatio), ['Skill05', 3])
  assert.deepEqual(param(passive.MDF_ActionDelayRatio), ['PassiveSkill01', 1])
  assert.deepEqual(param(passive.MDF_CrackedDamage), ['PassiveSkill01', 2])
  const [onAttack] = callback('Passive', 'OnAfterBeingAttacked')
  assert.equal(modifier(onAttack.Predicate), key + 'Charge')
  const reductions = onAttack.SuccessTaskList[0].SuccessTaskList
  assert.equal(reductions[0].ModifierName, key + 'Brave')
  assert.equal(reductions[0].ValueType, 'Layer')
  const effects = reductions.at(-1).FailedTaskList
  const recovery = effects.find((x) => x.AddMaxSPRatio)
  assert.equal(recovery.TargetType.Alias, 'AllLightTeamOnlyAddSPOnceForServant')
  assert.ok(effects.some((x) => x.AddNormalizedValue))
  const crack = effects.find((x) => x.AttackProperty).AttackProperty
  assert.equal(crack.FormulaType, 'ByMaxHP')
  assert.equal(crack.FinalFormulaType, 'ByBaseDamage')
  const greatsword = script('Skill06_Phase02')
  const countTargets = greatsword.find((x) => x.$type.endsWith('Retarget'))
  assert.equal(countTargets.TargetType.Alias, 'AllLightTeam')
  assert.equal(countTargets.TaskList[0].DynamicKey.Value, 'Skill06Count')
  const scaling = ordinary('06')[0]
  assert.equal(scaling.DynamicKey.Value, 'Skill06Damage')
  assert.deepEqual(param(scaling.Value), ['Skill06', 0])
  assert.equal(scaling.Value.PostfixExpr.OpCodes, 'AQABAQUR')
  const strike = greatsword.find((x) => x.AttackProperty)
  assert.equal(strike.TargetType.Alias, 'AllEnemy')
  assert.equal(strike.AttackProperty.SPHitRatio.FixedValue.Value, 1)
  assert.ok(greatsword.indexOf(strike) < greatsword.indexOf(findMod(greatsword, 'Brave')))
  const carrier = await checkCarrier(callback)
  return {
    legionBody: 4014012,
    legionOpeningSkills: [12, 13, 14],
    legionCharge: [5, 6, 11],
    titan: true,
    carrier,
  }
}
