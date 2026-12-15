import assert from 'node:assert/strict'
import { readTable } from './excel.mjs'

// 30127122. Check the actual branch for 4014020, not the enhanced
// variant 4014022. The order between two actors remains a model assumption.
export async function checkCarrier(body) {
  const key = 'Monster_W4_Hearse_00_'
  const n = 'Monster_W4_Nikadory_00_'
  const [script, config, ai, copy] = await Promise.all([
    readTable(key + 'Ability', undefined, 'Config/ConfigAbility/Monster/'),
    readTable(key + 'Config', undefined, 'Config/ConfigCharacter/Monster/'),
    readTable(key + 'AI', undefined, 'Config/ConfigAI/'),
    readTable('Monster_W4_HearsePart_00_Ability', undefined, 'Config/ConfigAbility/Monster/'),
  ])
  const actions = (name) => script.AbilityList.find((a) => a.Name === key + name).OnStart
  const callback = (name, event) =>
    script.GlobalModifiers[key + name]._CallbackList.find((c) => c.Event === event).CallbackConfig
  const mod = (x) => x.ModifierName?.Value
  const param = (hash) => {
    const { TriggerKey, Index } = config.DynamicValues.Floats[hash].ReadInfo
    return [TriggerKey, Index]
  }
  const decisions = ai.DecisionList.map((d) => {
    const [phase, flag] = d.ConsiderAxisList[0].Predicate.PredicateList
    const [set, cast] = d.RootTask.TaskList
    assert.equal(flag.DynamicKey.Value, 'AIFlag')
    return [
      phase.CompareValue.FixedValue.Value,
      flag.CompareValue.FixedValue.Value,
      set.ResetValue.FixedValue.Value,
      cast.SkillName,
    ]
  })
  assert.deepEqual(decisions, [
    [1, 1, 1, 'Skill01'],
    [2, 1, 2, 'Skill01'],
    [2, 2, 3, 'Skill02'],
    [2, 3, 4, 'Skill04'],
    [2, 4, 1, 'Skill03'],
  ])
  const insert = actions('PassiveSkill_Insert')
  assert.ok(insert.some((x) => mod(x) === 'OneMorePerTurn'))
  assert.equal(insert.find((x) => x.DynamicKey?.Value === 'MDF_TurnCount').NewValue.FixedValue.Value, 2)
  const transition = insert
    .flatMap((x) => x.TaskList ?? [])
    .find((x) => x.SuccessTaskList?.some((t) => t.DynamicKey?.Value === 'MDF_CurrentTurn'))
  assert.ok(transition.Predicate.PredicateList[0].$type.endsWith('.ByIsTurnOwnerEntity'))
  assert.equal(mod(transition.Predicate.PredicateList[1]), n + 'InTurn')
  assert.deepEqual(
    [transition.SuccessTaskList, transition.FailedTaskList].map((xs) => xs[0].NewValue.FixedValue.Value),
    [2, 1],
  )
  assert.equal(mod(body('WithHearse', 'OnPhase1')[0]), n + 'InTurn')
  const [begin] = body('WithHearse', 'OnActionPhaseBegin')
  assert.equal(mod(begin.Predicate), 'OneMore')
  assert.equal(begin.Predicate.Inverse, true)
  assert.equal(mod(begin.SuccessTaskList[0]), n + 'InTurn')
  const [normal] = callback('Passive', 'OnListenTurnPhase2Begin')
  const [delay] = normal.SuccessTaskList[0].SuccessTaskList
  assert.equal(delay.Predicate.DynamicKey.Value, 'MDF_TurnCount')
  assert.equal(delay.Predicate.CompareValue.FixedValue.Value, 1)
  assert.equal(delay.SuccessTaskList[0].Value.FixedValue.Value, 0)
  assert.equal(delay.FailedTaskList[0].Value.FixedValue.Value, 1)
  const link = delay.SuccessTaskList.find((t) => t.LinkOwner)
  assert.equal(link.LinkOwner.Alias, n + 'Self')
  assert.equal(link.OrderInLink, 1)
  const mark = actions('Skill02_Phase02').find(
    (t) =>
      t.Predicate?.TargetMonsterTemplateID?.FixedValue?.Value === 4014022 &&
      t.FailedTaskList?.some((v) => mod(v) === key + 'Sign'),
  )
  const [add] = mark.FailedTaskList
  assert.equal(add.TargetType.Alias, 'AllLightTeam.RemoveServant')
  assert.deepEqual(param(add.DynamicValues.MDF_DamageTakenUpRatio.PostfixExpr.DynamicHashes[0]), [
    'Skill02',
    0,
  ])
  assert.equal(callback('Sign', 'OnStack')[0].Property, 'AllDamageTypeTakenRatio')
  const death = copy.GlobalModifiers.Monster_W4_HearsePart_00_Passive._CallbackList.find(
    (x) => x.Event === 'OnBeforeDying',
  ).CallbackConfig
  const free = death.find((t) => t.Predicate?.DynamicKey?.Value === 'MDF_KillByHearse')
  assert.equal(free.Predicate.CompareValue.FixedValue.Value, 0)
  const owner = free.SuccessTaskList.find((t) => mod(t.Predicate ?? {}) === key + 'AlreadyAdd')
  assert.equal(owner.Predicate.CasterFilter.Alias, 'ModifierOwnerEntity')
  assert.ok(owner.TaskList.some((t) => mod(t) === key + 'Sign' && t.$type.endsWith('.RemoveModifier')))
  const absorb = actions('Skill04_Phase02')
  const removal = absorb.find(
    (t) =>
      t.TargetType?.Alias === 'CasterSummonedMinions' &&
      t.TaskList?.[0]?.DynamicKey?.Value === 'MDF_KillByHearse',
  )
  assert.equal(removal.TaskList[0].NewValue.FixedValue.Value, 1)
  assert.ok(removal.TaskList.at(-1).$type.endsWith('.SetDieImmediately'))
  assert.ok(absorb.some((t) => t.SuccessTaskList?.some((x) => x.$type.endsWith('.ExitBreakState'))))
  const release = actions('Skill03_Phase02')
  const count = release.find((t) => t.ValueType === 'Layer')
  assert.equal(count.ModifierName, key + 'Enhance')
  const formula = release.find((t) => t.SuccessTaskList?.[0].DynamicKey?.Value === 'Skill03Damage')
  const [four, normalHit] = [formula.SuccessTaskList, formula.FailedTaskList].map(
    (t) => t[0].Value.PostfixExpr,
  )
  assert.equal(four.OpCodes, 'AQABAQAAAQIDBAMBAwIR')
  assert.equal(normalHit.OpCodes, 'AQABAQAAAQIDBAMR')
  assert.equal(normalHit.FixedValues[0].Value, 4)
  assert.deepEqual(
    [0, 1, 3].map((i) => param(four.DynamicHashes[i])),
    [
      ['Skill03', 0],
      ['Skill03', 3],
      ['Skill03', 4],
    ],
  )
  const hits = release.filter((t) => t.TaskList?.[1]?.AttackProperty?.DamageValue)
  assert.ok(
    hits.every((t) => t.TargetType.Alias === 'AllLightTeam.RemoveServant' && t.TaskList[0].Value === 'MaxHP'),
  )
  const split = hits.map((t) => t.TaskList[1].AttackProperty)
  for (const h of split) assert.equal(h.DamageValue.PostfixExpr.OpCodes, 'AAABAAQBAQQR')
  assert.deepEqual(
    split.map((h) => h.DamageValue.PostfixExpr.FixedValues[0].Value),
    [0.1, 0.1, 0.1, 0.7],
  )
  assert.deepEqual(
    split.map((h) => h.SPHitRatio.FixedValue.Value),
    [0.1, 0.1, 0.1, 0.7],
  )
  const [read, delta] = callback('Skill03_Prepare', 'OnBeforeHitAll')
  assert.equal(read.Value, 'Defence')
  assert.equal(delta.Defender_DefenceDelta.PostfixExpr.OpCodes, 'AAABAAMR')
  assert.equal(delta.Defender_DefenceDelta.PostfixExpr.FixedValues[0].Value, 0)
  assert.ok(release.indexOf(hits.at(-1)) < release.findIndex((t) => mod(t) === key + 'Sign'))
  return 4014020
}
