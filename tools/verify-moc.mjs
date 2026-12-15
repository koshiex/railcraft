// Rebuild the 4.7 season from the encounter tables. The default invocation
// only compares. With a local extract, append --write to refresh the JSON.
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { initialAVRatio, revision, table } from './excel.mjs'
import { ELEMENTS } from '../shared/schema.js'

import { attackStrength, attackInfo, effectHitRate } from '../shared/attacks.js'
import { followers } from '../shared/summons.js'
import { legionCopy, transferRatio } from '../shared/legion.js'
const [
  groups,
  schedules,
  maze,
  stages,
  invasions,
  invasionParams,
  hardModes,
  eliteGroups,
  buffs,
  events,
  monsters,
  templates,
  skills,
  ru0,
  ru1,
] = await Promise.all(
  [
    'ChallengeGroupConfig',
    'ScheduleDataChallengeMaze',
    'ChallengeMazeConfig',
    'StageConfig',
    'StageInvasionConfig',
    'StageMonsterInvasionParam',
    'HardLevelGroup',
    'EliteGroup',
    'MazeBuff',
    'BattleEventConfig',
    'MonsterConfig',
    'MonsterTemplateConfig',
    'MonsterSkillConfig',
    'TextMapRU_0',
    'TextMapRU_1',
  ].map(table),
)
const label = ({ Hash }) => ru1[Hash] ?? ru0[Hash]
const group = groups.find((x) => x.GroupID === 1037)
const schedule = schedules.find((x) => x.ID === group.ScheduleDataID)
const effect = events.find((x) => x.BattleEventID === 30150)
const params = effect.ParamList.map((v) => v.Value)
assert.equal(label(group.GroupName), 'Эхо тьмы')
assert.equal(schedule.BeginTime, '2026-12-14 04:00:00')
assert.equal(schedule.EndTime, '2027-01-25 04:00:00')
assert.deepEqual(effect.AbilityList, ['BattleEventAbility_Challenge_Month_50'])
assert.equal(effect.Speed.Value, 100)
assert.deepEqual(params, [0.5, 1, 15, 0.12, 0.02, 0.012])
assert.deepEqual(buffs.find((b) => b.ID === group.MazeBuffID).ParamList, effect.ParamList)

assert.deepEqual(
  [300202003, 300202004, 300202005].map((id) =>
    skills.find((s) => s.SkillID === id).ParamList.map((x) => x.Value),
  ),
  [[2], [20], [2, 20]],
)
assert.deepEqual(
  [401206001, 401402001, 401401211].map((id) =>
    skills.find((s) => s.SkillID === id).ParamList.map((x) => x.Value),
  ),
  [[1, 0, transferRatio, transferRatio, 1.2], [0.5], [7, 0.1, 0.1, 0.15, 0.1, 0.01]],
)
assert.deepEqual(
  [404401007, 404401010, 404401011, 404401012, 404401013].map((id) =>
    skills.find((s) => s.SkillID === id).ParamList.map((x) => x.Value),
  ),
  [[0.2], [18, 0.5, 1, 0.5, 0.6, 1], [4, 0.7], [0.4, 10, 10, 1], [0.4, 0, 0.5, 1, 1.5, 5]],
)
assert.deepEqual(
  [302403004, 302403006, 302403007, 302403009, 802201204].map((id) =>
    skills.find((s) => s.SkillID === id).ParamList.map((x) => x.Value),
  ),
  [
    [0.5, 0.5, 2, 2],
    [20, 2],
    [0.01, 0.1, 0.15],
    [1, 5, 0.75, 0.25],
    [0.15, 1, 0.1, 3, 10, 30],
  ],
)
const swarmAttacks = [302403001, 302403002, 302403003, 302403005, 802201201].map((id) =>
  skills.find((s) => s.SkillID === id),
)
assert.deepEqual(
  swarmAttacks.map((s) => s.SPHitBase.Value),
  [10, 10, 10, 10, 10],
)
assert.deepEqual(
  swarmAttacks.map((s) => s.ParamList.map((p) => p.Value)),
  [
    [2.4, 0.3],
    [2.4, 1.8, 0.3],
    [3, 0.4],
    [3, 0.5],
    [2, 1, 0.5, 3, 5],
  ],
)
const nikador = skills
  .filter((s) => Math.trunc(s.SkillID / 100) === 4014012)
  .sort((a, b) => a.SkillID - b.SkillID)
assert.deepEqual(
  nikador.map((s) => [s.SkillTriggerKey, s.SPHitBase?.Value ?? 0, s.ParamList.map((x) => x.Value)]),
  [
    ['Skill01', 10, [2.2]],
    ['Skill11', 10, [1.6, 1.4]],
    ['Skill02', 15, [2.6]],
    ['Skill12', 15, [2.8]],
    ['Skill03', 10, [1.6, 1.8]],
    ['Skill13', 10, []],
    ['Skill04', 5, [0.9, 5, 10]],
    ['Skill14', 5, []],
    ['Skill05', 5, [0.8, 12, 0.3, 0.15]],
    ['Skill06', 15, [14]],
    ['PassiveSkill01', 0, [7, 0.1, 0.1, 0.15, 0.1, 0.01]],
    ['PassiveSkill02', 0, [0.3, 2, 0.1, 0.2, 0.6, 0.3]],
  ],
)
assert.deepEqual(
  nikador.map((s) => s.DelayRatio.Value),
  [1, 1, 1, 1, 1, 1, 1, 1, 1.25, 1, 1, 1],
)
const carrier = [401402001, 401402002, 401402003, 401402004].map((id) => skills.find((s) => s.SkillID === id))
assert.deepEqual(
  carrier.map((s) => [s.SkillTriggerKey, s.SPHitBase?.Value ?? 0, s.ParamList.map((v) => v.Value)]),
  [
    ['Skill01', 10, [0.5]],
    ['Skill02', 0, [0.1]],
    ['Skill03', 20, [0.9, 1.5, 0.3, 0.15, 0.3]],
    ['Skill04', 0, []],
  ],
)
assert.ok(carrier.every((s) => s.DelayRatio.Value === 1))
const sam = skills
  .filter((s) => Math.trunc(s.SkillID / 100) === 3024020)
  .sort((a, b) => a.SkillID - b.SkillID)
assert.deepEqual(
  sam.map((s) => s.SPHitBase?.Value ?? s.SPHitBase ?? 0),
  [10, 10, 15, 0, 20, 0, 0],
)
assert.deepEqual(
  sam.map((s) => s.ParamList.map((p) => p.Value)),
  [
    [2],
    [2.2, 1.6, 2.4, 1.6],
    [1.8],
    [0.5, 0.03, 180, 0.28, 0.5, 5],
    [2.7, 1.2, 3, 0.8],
    [0.01, 1.5, 0.3, 1.6, 0.9],
    [],
  ],
)
const foes = {},
  waves = []
const round = (x) => Math.round(1e8 * x) / 1e8
function position(id, hard, elite) {
  const m = monsters.find((m) => m.MonsterID === id)
  const t = templates.find((t) => t.MonsterTemplateID === m.MonsterTemplateID)
  const stat = (key) =>
    t[key + 'Base'].Value *
    (m[key + 'ModifyRatio']?.Value ?? 1) *
    (hard[key + 'Ratio']?.Value ?? 1) *
    (elite[key + 'Ratio']?.Value ?? 1)
  {
    assert.ok(attackInfo(id), String(id))
    assert.equal(
      attackStrength({ attackId: id, level: hard.Level, attackGroup: 'hall' }),
      round(stat('Attack')),
      String(id),
    )
    assert.equal(effectHitRate(hard.Level, 'hall'), hard.StatusProbability.Value)
  }
  const res = Object.fromEntries(
    ELEMENTS.map((k) => [k, m.DamageTypeResistance.find((r) => r.DamageType === k)?.Value.Value ?? 0]),
  )
  assert.deepEqual(
    Object.keys(res)
      .filter((k) => !res[k])
      .sort(),
    [...m.StanceWeakList].sort(),
  )
  assert.equal(t.StanceCount, 1)
  assert.ok(Math.abs(stat('Defence') - 10 * (hard.Level + 20)) < 0.001)
  assert.ok(['LittleBoss', 'Elite', 'MinionLv2'].includes(t.Rank))
  const initial = initialAVRatio(t)
  assert.equal(initial === 0, id === 8033020)
  if (attackInfo(id)?.speedBase) assert.equal(attackInfo(id).initialAVRatio ?? 1, initial, String(id))
  if (id === 3024020)
    assert.equal(round((t.StatusProbabilityBase?.Value ?? 0) + (hard.StatusProbability?.Value ?? 0)), 0.32)
  const debuffs = Object.fromEntries(m.DebuffResist.map((r) => [r.Key, r.Value.Value]))
  for (const k of Object.keys(debuffs))
    assert.ok(
      ['STAT_CTRL', 'STAT_Confine', 'STAT_Entangle', 'STAT_CTRL_Frozen', 'STAT_DOT_Burn'].includes(k),
      id + ' ' + k,
    )
  assert.ok(label(m.MonsterName))
  foes[id] = { name: label(m.MonsterName), rank: t.Rank, weak: m.StanceWeakList, res, debuffs, initial }
  return {
    id,
    hp: Math.round(stat('HP')),
    ...([3024020, 3024030, 8022012, 4014012].includes(id) ? { attack: round(stat('Attack')) } : {}),
    spd: round(stat('Speed')),
    bar: t.StanceBase ? round(stat('Stance') / 3) : 0,
    effectRes: round((t.StatusResistanceBase?.Value ?? 0) + (hard.StatusResistance?.Value ?? 0)),
  }
}

for (const floor of maze.filter((f) => f.GroupID === 1037).sort((a, b) => a.Floor - b.Floor)) {
  assert.equal(floor.ChallengeCountDown, 30)
  for (const half of [1, 2]) {
    const [stageId] = floor['EventIDList' + half]
    const stage = stages.find((s) => s.StageID === stageId)
    assert.equal(stage.HardLevelGroup, 3)
    assert.equal(stage.MonsterList.length, 2)
    assert.ok(
      stage.StageConfigData.some(
        (o) => Object.values(o).includes('30150') && Object.values(o).includes('_CreateBattleEvent'),
      ),
    )
    const hard = hardModes.find((x) => x.HardLevelGroup === stage.HardLevelGroup && x.Level === stage.Level)
    const elite = eliteGroups.find((x) => x.EliteGroup === stage.EliteGroup)
    for (const [i, group] of stage.MonsterList.entries()) {
      const key = [floor.Floor, half, i + 1].join('.')
      const positions = Object.keys(group).map((_, j) => position(group['Monster' + j], hard, elite))
      if (key === '11.1.2' || key === '12.1.2') {
        const swarm = key === '12.1.2'
        if (swarm) {
          assert.equal(positions[0].attack, 625.5117)
          assert.equal(hard.StatusProbability.Value, 0.36)
        }
        const boss = monsters.find((m) => m.MonsterID === positions[0].id)
        assert.equal(boss.MonsterID, swarm ? 3024030 : 4044010)
        assert.equal(events.find((e) => e.BattleEventID === 20024).Speed.Value, 170)
        assert.deepEqual(boss.SummonIDList, swarm ? [8022012] : [401201015, 403201002, 403203002])
        for (const [index, cfg] of (swarm
          ? [followers.sting]
          : [followers.warrior, followers.blade, followers.axe]
        ).entries()) {
          const id = boss.SummonIDList[index]
          assert.equal(id, cfg.id)
          assert.equal(cfg.level, hard.Level)
          const add = position(id, hard, elite)
          assert.deepEqual(add, {
            id,
            hp: cfg.maxHp,
            spd: cfg.spd,
            bar: cfg.toughness,
            effectRes: cfg.effectRes,
            ...(swarm ? { attack: positions[0].attack } : {}),
          })
          const f = foes[id]
          assert.equal(f.name, cfg.name)
          assert.equal(f.rank, 'MinionLv2')
          assert.equal(f.initial, 1)
          assert.deepEqual(f.weak.toSorted(), cfg.weak.toSorted())
          assert.deepEqual(f.res, cfg.res)
          assert.deepEqual(f.debuffs, {})
          delete foes[id]
        }
      }
      if (key === '12.2.2') {
        const [shell] = positions
        assert.equal(shell.id, 4014020)
        assert.equal(shell.bar, 0)
        assert.ok(monsters.find((m) => m.MonsterID === shell.id).SummonIDList.includes(4014012))
        shell.body = position(4014012, hard, elite)
        assert.equal(shell.hp, shell.body.hp)
        assert.equal(shell.body.bar, 240)
        assert.equal(shell.body.attack, 625.5117)
        const add = position(4012060, hard, elite)
        const a = legionCopy(0)
        assert.equal(hard.Level, a.level)
        assert.deepEqual(add, {
          id: 4012060,
          hp: a.maxHp,
          bar: a.toughness,
          spd: a.spd,
          effectRes: a.effectRes,
        })
        assert.equal(legionCopy(0, 2).maxHp, Math.round(a.maxHp * 1.2))
        const f = foes[4012060]
        assert.equal(f.rank, 'MinionLv2')
        assert.equal(f.initial, 1)
        assert.deepEqual(f.weak.toSorted(), a.weak.toSorted())
        assert.deepEqual(f.res, a.res)
        assert.deepEqual(f.debuffs, { STAT_CTRL: a.controlRes })
        delete foes[4012060]
      }
      waves.push({ key, stageId, encounter: floor.ID, level: stage.Level, positions })
    }
  }
}
const instances = waves.flatMap((w) => w.positions)
assert.equal(waves.length, 48)
assert.equal(instances.length, 108)
assert.deepEqual(
  instances.filter((p) => !p.bar).map((p) => p.id),
  [4014020],
)
assert.equal(new Set(instances.map((p) => p.id)).size, 42)
const marked = invasions.filter((x) => waves.some((w) => w.stageId === x.StageID))
assert.deepEqual(
  marked.map((x) => [x.StageID, x.InvasionID, x.MonsterInvasionList.map((t) => t.DBLDCKODNEN)]),
  [[30127112, 2, [1003010, 4034010]]],
)
assert.deepEqual(
  invasionParams.find((x) => x.InvasionID === 2).ParamList.map((v) => v.Value),
  [0.4, 0.4, 1, 1, 0.72],
)
const data = { revision, group: group.GroupID, name: label(group.GroupName), foes, waves }
const file = new URL('../server/moc.json', import.meta.url)
if (process.argv[3] === '--write') await writeFile(file, JSON.stringify(data) + '\n')
assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), data)
console.log({
  revision,
  group: 1037,
  waves: waves.length,
  positions: instances.length,
  distinct: Object.keys(foes).length - 1,
  linkedBody: 4014012,
  gluttonyII: marked[0].MonsterInvasionList.length,
  params,
})
if (process.argv[3] !== '--write') {
  const { checkHallActions } = await import('./check-hall-actions.mjs')
  console.log(checkHallActions(waves, foes, skills))
}
