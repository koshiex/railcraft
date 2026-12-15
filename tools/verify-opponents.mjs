// Exercise the same public profiles, policies and replay rules used by
// the web application. No network calls or local game installation.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { catalog, presets, makeMember, MODEL } from '../server/catalog.js'
import { run } from '../server/model.js'
import { attempt } from '../server/trials.js'
import { setAttackMode } from '../shared/attack-mode.js'
import { plans } from '../shared/enemy-plans.js'
import { changeEnemy, resizeFormation } from '../shared/formation.js'
import { opponentProfile } from '../shared/opponent-profile.js'
import { withNode, withWave } from '../shared/hall.js'
import { identity, validateProfile } from '../shared/schema.js'
import { inspectReport } from './inspect-report.mjs'

const {
  values: { extended },
} = parseArgs({ options: { extended: { type: 'boolean' } } })
const totals = { battles: 0, active: 0, rolled: 0, timeline: 0, received: 0, changedUlts: 0, failed: 0 }
const units = new Set()
const moves = new Set()
const ults = (r) => r.timeline.filter((e) => e.action === 'Q').map((e) => [e.charId, e.av])
const credits = (r) => r.byMember.reduce((t, m) => t + (m.enemyEnergy?.credited ?? 0), 0)
const label = (p, id) =>
  [id, p.team.map((m) => m.charId).join('/'), p.enemy.attacks, p.enemy.attackId].join(' · ')
function inspect(p, r, active) {
  inspectReport(r, p)
  for (const m of r.byMember) units.add(m.charId)
  for (const e of r.timeline) {
    if (e.enemyMove) moves.add(e.enemyMove.id)
    if (!active) {
      assert.ok(!e.incoming && !e.affliction && !e.enemyMove, 'passive scenario executed a skill')
    }
    for (const hit of e.incoming ?? []) {
      totals.received++
      if (hit.indirect) {
        assert.ok(!hit.regeneration)
        continue
      }
      assert.ok(hit.regeneration)
      if (hit.regeneration.special) {
        // e.g. Newbud can change on HP loss, independently of hit energy.
        assert.equal(hit.regeneration.generated, 0)
        assert.equal(hit.regeneration.credited, 0)
      } else {
        assert.ok(
          Math.abs(
            hit.regeneration.credited -
              ((hit.antinomy?.before ?? hit.energyAfter) +
                (hit.mark?.drained ?? 0) -
                (hit.mark?.shared ?? 0) -
                hit.energyBefore),
          ) < 1e-5,
          'mismatched hit credit for ' + hit.charId,
        )
      }
      assert.ok(hit.maxHp > 0)
    }
  }
  totals.battles++
  totals.active += Number(active)
  totals.timeline += r.timeline.length
}
function check(profile, id, rolled = true, control = true) {
  try {
    const p = validateProfile(profile, catalog)
    const r = run(p)
    inspect(p, r, true)
    if (control) {
      const off = { ...p, enemy: setAttackMode(p.enemy, catalog, 'off') }
      const other = run(off)
      inspect(off, other, false)
      assert.equal(credits(other), 0)
      if (JSON.stringify(ults(r)) !== JSON.stringify(ults(other))) totals.changedUlts++
      if (id === 'example') {
        assert.ok(credits(r) > 0)
        assert.notDeepEqual(ults(r), ults(other))
        console.log({
          case: presets[1].name,
          credited: credits(r),
          off: [other.total, ults(other).length],
          on: [r.total, ults(r).length],
        })
      }
    }
    if (rolled) {
      const replay = attempt({ profile: p, seed: 73001, index: 2 })
      inspect(p, replay, true)
      totals.rolled++
    }
  } catch (error) {
    totals.failed++
    if (totals.failed <= 20)
      console.error(label(profile, id), error.stack.split('\n').slice(0, 10).join('\n'))
  }
}
const main = structuredClone(presets[1].profile)
check(main, 'example')
main.options.beamWidth = 1
main.battle.cycles = 5
const teams = extended ? presets.map(({ profile }) => profile.team) : [main.team]
for (const enemy of catalog.enemies.filter((e) => e.attackId)) {
  for (const [i, team] of teams.entries()) {
    // A large HP budget lets anchored rotations reach subsequent actions.
    const target = { ...enemy, defeatAll: true, maxHp: 10000000 }
    check({ ...main, team, enemy: target }, 'named ' + enemy.name, true, !i)
  }
}
console.log('named', totals)
for (const stage of catalog.stages) {
  check(withWave(main, stage, undefined, true, true), stage.key)
  if (!stage.key.endsWith('.1')) continue
  for (const [i, team] of teams.entries()) {
    const node = stage.key.slice(0, -2)
    const focus = stage.positions.length === 2 ? i % 2 : undefined
    const p = withNode({ ...main, team }, catalog.stages, node, { focus })
    check(p, node, true, !i)
  }
}
console.log('hall', totals)
if (extended) {
  // Small parties exercise the selection of neighbours, single remaining
  // targets, spirits, counters, and healing of required (non-summoned) foes.
  const groups = [
    [1221],
    [8007],
    [1407],
    [1101],
    [1413, 1407],
    [1308, 1107],
    [1217, 1221, 1107],
    [1105, 1211, 8007, 1001],
  ]
  for (const key of Object.keys(plans)) {
    for (const [i, ids] of groups.entries()) {
      const level = [65, 66, 80, 95, 120, 120, 95, 95][i]
      const foe = opponentProfile({ attackId: Number(key), level, attackGroup: i % 2 ? 'hall' : undefined })
      const enemy = resizeFormation(
        { ...changeEnemy(main.enemy, 0, foe), defeatAll: true, maxHp: 2e7 },
        i >= 6 ? 5 : 1,
      )
      const battle = {
        ...main.battle,
        cycles: 6,
        startEnergyPct: i % 2,
        stopOnLethal: i === 3,
        startHpPct: ids.map(() => [1, 0.75, 0.4, 0.2][i % 4]),
      }
      const team = ids.map((id) => makeMember(String(id)))
      const options = { ...main.options, techniques: i % 2 === 1 }
      check({ ...main, team, enemy, battle, options }, 'custom ' + key, i % 2 === 1, false)
    }
  }
  console.log('custom', totals)
}
for (const { id } of catalog.characters) {
  const team = [
    makeMember(id),
    ...['1304', '1217', '1107', '1221', '1413']
      .filter((x) => identity(x) !== identity(id))
      .slice(0, 3)
      .map((x) => makeMember(x)),
  ]
  for (const node of extended ? ['10.2', '11.1', '11.2', '12.1', '12.2'] : ['12.2']) {
    const p = withNode({ ...main, team }, catalog.stages, node)
    check(p, node + ' E0', true, false)
    if (extended) {
      p.team = p.team.map((m) => ({ ...m, eidolon: 6 }))
      p.options = { ...p.options, techniques: true }
      check(p, node + ' E6', true, false)
    }
  }
}
console.log({ model: MODEL, ...totals, forms: units.size, moves: moves.size })
assert.equal(totals.failed, 0)
assert.equal(units.size, catalog.characters.length)
