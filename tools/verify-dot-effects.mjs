// Check event timing and recipients in the archived 4.7 scripts,
// separately from the numerical multipliers checked by verify:skills.
import assert from 'node:assert/strict'
import { revision, readTable, ability } from './excel.mjs'
import { checkLegion } from './check-legion-effects.mjs'
import { checkCounters } from './check-counter-effects.mjs'
import { DATA } from '../vendor/engine2/index.js'
const equip = (file) => readTable(file, undefined, 'Config/ConfigAbility/Equip/')
const [early, v35, hys, config] = await Promise.all([
  equip('EquipmemtAbility'),
  equip('Equip35'),
  ability('Harscyline'),
  readTable('Avatar_Harscyline_00_Config', undefined, 'Config/ConfigCharacter/Avatar/'),
])
const mods = (source, id) => source.AbilityList.find((a) => a.Name === 'Ability' + id).Modifiers
const event = (source, key) => source._CallbackList.find((e) => e.Event === key).CallbackConfig
const [wildfire] = event(mods(early, 21023).MEquip_21023_Main, 'OnEnterBattle')
assert.ok(wildfire.Predicate.$type.endsWith('ByCompareWaveCount'))
assert.equal(wildfire.Predicate.CompareType, 'Equal')
assert.equal(wildfire.Predicate.CompareValue.FixedValue.Value, 1)
const [eyes] = event(mods(early, 23011).MEquip_23011_Main, 'OnEnterBattle')
for (const targets of [wildfire.SuccessTaskList[0], eyes]) {
  assert.equal(targets.TargetType.Alias, 'AllTeamMember')
  assert.equal(targets.Predicate.CompareType, 'Less')
  assert.equal(targets.Predicate.CompareValue.FixedValue.Value, 1)
  assert.equal(targets.TaskList[0].FormulaType, 'HealByTargetLostHP')
}
const sword = mods(early, 21010).MEquip_21010_Main
const [before] = event(sword, 'OnBeforeHit')
assert.equal(before.Predicate.TargetType.Alias, 'DamageDefenderEntity')
assert.equal(before.Predicate.CasterFilter.Alias, 'Caster')
const reset = before.FailedTaskList[0].SuccessTaskList
assert.ok(reset.some((t) => t.Attacker_AllDamageTypeAddedRatio))
assert.ok(
  reset.some(
    (t) => t.$type.endsWith('RemoveModifier') && t.ModifierName.Value === 'MEquip_21010_DamageAddedRatio',
  ),
)
const [after] = event(sword, 'OnAfterHit')
assert.equal(after.FailedTaskList[0].ModifierName.Value, 'MEquip_21010_DamageAddedRatio')
const v33 = await equip('Equip33')
assert.equal(v33.GlobalModifiers.MEquip_23042_AllDamageTypeTakenRatio.Stacking, 'Replace')
const sky = mods(v33, 23042)
const [all] = event(sky.MEquip_23042_Main, 'OnBeforeSkillUse')[0].SuccessTaskList
assert.equal(all.TargetType.Alias, 'AllLightTeam')
const cost = all.TaskList.find((t) => t.$type.endsWith('LoseHPByRatio'))
assert.equal(cost.RatioType, 'CurrentHP')
assert.equal(cost.Floor.FixedValue.Value, 1)
const [, bonus] = event(sky.MEquip_23042_Sub, 'OnAfterAttack')
assert.equal(bonus.SuccessTaskList[0].TargetType.Alias, 'AttackTargetList')
assert.equal(bonus.SuccessTaskList[0].AttackProperty.AttackType, 'Pursued')
const [skill] = event(sky.MEquip_23042_Sub, 'OnBeforeSkillUse')
assert.equal(skill.SuccessTaskList[0].TargetType.Alias, 'AllDarkTeam')
const showtime = mods(early, 21041)
const [trick] = event(showtime.MEquip_21041_Main, 'OnAddModifierSuc')
const [team, kind] = trick.Predicate.PredicateList
assert.equal(team.Team, 'TeamDark')
assert.equal(kind.TargetStatusType, 'Debuff')
assert.equal(trick.SuccessTaskList[0].ModifierName.Value, 'MEquip_21041_Sub')
assert.equal(event(showtime.MEquip_21041_Sub, 'OnStack')[1].Property, 'AllDamageTypeAddedRatio')
const prophet = mods(early, 23022)
const flags = event(prophet.MEquip_23022_Main, 'OnBeforeHitAll')
assert.deepEqual(
  flags.map((t) => t.Predicate.PredicateList[0].Flag),
  ['STAT_DOT_Poison', 'STAT_DOT_Bleed', 'STAT_DOT_Burn', 'STAT_DOT_Electric'],
)
for (const task of flags) {
  const [target, flag] = task.Predicate.PredicateList
  assert.equal(target.TargetType.Alias, 'DamageDefenderEntity')
  assert.equal(flag.Inverse, true)
  const [record, attack, stack] = task.SuccessTaskList
  assert.equal(record.ModifierName.Value, flag.ModifierName.Value)
  assert.ok(attack.Attacker_AttackAddedRatio)
  assert.equal(stack.ModifierName.Value, 'MEquip_23022_Sub')
}
assert.equal(prophet.MEquip_23022_Sub.MaxLayer, 4)
const ocean = mods(v35, 23047)
const [listen] = event(ocean.MEquip_23047_Main, 'OnListenModifierOnStack')
assert.equal(listen.Predicate.PredicateList[0].TargetStatusType, 'Debuff')
assert.equal(listen.SuccessTaskList[0].TargetType.Alias, 'ParamEntity')
const mark = ocean.MEquip_23047_Sub2
assert.equal(mark.Stacking, 'Replace')
assert.equal(mark.TaskListTemplate[0].TaskList[0].CasterFilter.Alias, 'Caster')
assert.ok(event(mark, 'OnModifierRemove').length)
assert.ok(event(mark, 'OnBeforeBeingAttacked').length)
const zone = event(hys.GlobalModifiers.MAvatar_Harscyline_00_HaloDebuff, 'OnStack')
assert.deepEqual(
  zone.slice(0, 2).map((x) => x.Property),
  ['DefenceAddedRatio', 'AttackAddedRatio'],
)
assert.equal(zone[2].SuccessTaskList[0].Property, 'AllDamageTypeResistance')
const ref = (value) => config.DynamicValues.Floats[value.PostfixExpr.DynamicHashes[0]].ReadInfo
const [mask, technique, talent] = hys.GlobalTemplates.map((t) => t.TaskList)
const names = mask.slice(5, 9).map((x) => x.Predicate.ModifierName.Value)
assert.deepEqual(
  names,
  ['Tear', 'Electric', 'Burn', 'Poison'].map((x) => 'MAvatar_Harscyline_00_DOT_' + x),
)
assert.ok(mask.slice(5, 9).every((x) => x.Predicate.Inverse))
assert.deepEqual(
  mask.at(-1).SuccessTaskList.map((x) => x.Value.FixedValue.Value),
  [1, 1, 1, 1],
)
const opener = hys.AbilityList.find((a) => a.Name.endsWith('_SkillMazeInLevel'))
const tasks =
  opener.Modifiers.StageAbility_Maze_Harscyline_Modifier._CallbackList[0].CallbackConfig[0].SuccessTaskList
const loop = tasks.find((x) => x.TaskList?.[0]?.Name === 'Harscyline_00_RandomDOT_Maze')
assert.deepEqual(ref(loop.MaxLoopCount), { Type: 'SkillParam', TriggerKey: 'SkillMaze', Index: 2 })
const hero = DATA.characters[1410]
assert.equal(hero.skills.find((s) => s.slot === 'technique').params[0][2], 2)
assert.equal(hero.eidolons[0].params[1], 1)
let pairs = 0
for (const [random, slot, index] of [
  [technique[0].TaskList[1], 'SkillMaze', 1],
  [talent[1], 'SkillP01', 0],
]) {
  assert.equal(random.OddsList.length, 4)
  for (const [i, branch] of random.TaskList.entries()) {
    const [first, copy] = branch.SuccessTaskList
    assert.equal(branch.Predicate.TriggerKey.Hash, '2089636447')
    assert.equal(first.ModifierName.Value, names[i])
    assert.equal(copy.ModifierName.Value, names[i] + '2')
    assert.deepEqual(ref(first.Chance), { Type: 'SkillParam', TriggerKey: slot, Index: index })
    assert.deepEqual(ref(copy.Chance), { Type: 'SkillRank', TriggerKey: 'Rank01', Index: 1 })
    assert.equal(branch.FailedTaskList.length, 1)
    pairs++
  }
}
assert.equal(pairs, 8)

// Auras are attached to an ally or a sprite. The two components of
// This Love, Forever replace each owner's own component independently.
const [v37, tribbie] = await Promise.all([equip('Equip37'), ability('Tribbie')])
const love = mods(v37, 23052)
const listener = event(love.MEquip_23052_Main, 'OnListenBeforeSkillUse')[0]
assert.equal(listener.Predicate.CompareType.Alias, 'ModifierOwnerEntity.GetServant')
const [enemy] = listener.SuccessTaskList
const [ally] = enemy.FailedTaskList
assert.equal(enemy.Predicate.Team, 'TeamDark')
assert.equal(ally.Predicate.PredicateList[0].Team, 'TeamLight')
assert.equal(ally.Predicate.PredicateList[1].CompareType, 'Equal')
assert.equal(ally.Predicate.PredicateList[1].Number.FixedValue.Value, 1)
function halo(m, parent, alias, property) {
  const child = m[parent].AdditionConfig.SubModifierList.find((o) => o.TargetType.Alias === alias)
  assert.equal(child.IsHaloStatus, true)
  assert.equal(event(m[child.Name], 'OnStack')[0].Property, property)
  return m[child.Name]
}
for (const [branch, alias, property] of [
  [enemy, 'AllLightTeamWithAllLightTeamUnselectable.RemoveBattleEvent', 'CriticalDamageBase'],
  [ally, 'AllDarkTeamWithAllDarkTeamUnselectable.RemoveBattleEvent', 'AllDamageTypeTakenRatio'],
]) {
  const sub = branch.SuccessTaskList[0]
  assert.equal(sub.TargetType.Alias, 'ModifierOwnerEntity.GetServant')
  assert.equal(halo(love, sub.ModifierName.Value, alias, property).Stacking, 'ReplaceByCaster')
}
halo(
  tribbie.GlobalModifiers,
  'MAvatar_Tribbie_00_SKL03_Buff',
  'AllEnemyWithUnSelectable',
  'AllDamageTypeTakenRatio',
)
console.log({
  revision,
  firstWave: wildfire.Predicate.CompareValue.FixedValue.Value,
  entryHealing: eyes.TaskList[0].FormulaType,
  trick: kind.TargetStatusType,
  defender: before.Predicate.TargetType.Alias,
  spriteAttack: bonus.SuccessTaskList[0].TargetType.Alias,
  prophetTypes: flags.length,
  enthrallment: mark.Stacking,
  zoneEffects: 3,
  independentPairs: pairs,
  checkedHalos: 3,
  ...(await checkCounters(early)),
  ...(await checkLegion()),
})
