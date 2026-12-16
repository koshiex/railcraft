import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import {
  conflict,
  combined,
  comparePairs,
  planFloor,
  floorSettings,
  classifyTime,
  evaluateFloor,
} from '../web/floor.ts'
import { parseShowcase } from '../shared/showcase.js'
import { avatar, output } from '../test-support/showcase.js'
import { fromInventory } from '../web/domain.ts'

const list = presets
  .slice(0, -1)
  .map(({ name, profile }, i) => ({ key: 'team' + i, name, team: profile.team }))
const defaults = floorSettings(12, catalog.stages)
const f = (left = list, right = list, settings = defaults) => planFloor(catalog, left, right, settings)
test('28 template builds produce 598 legal directed pairs with just 56 unique fights', () => {
  const { pairs, jobs, blocked } = f()
  assert.equal(pairs.length, 598)
  assert.equal(jobs.length, 56)
  assert.equal(blocked.hero, 28 * 28 - 598)
  assert.equal(jobs.filter((j) => j.half === 1).length, 28)
  for (const { profile } of jobs) {
    validateProfile(profile, catalog)
    assert.equal(profile.battle.startSP, 3)
    assert.equal(profile.battle.startEnergyPct, 0.5)
    assert.equal(profile.battle.cycles, 6)
    assert.equal(profile.options.beamWidth, 8)
    assert.equal(profile.options.critMode, 'expected')
    assert.ok(profile.enemy.defeatAll && profile.enemy.nextWave)
  }
  const pair = f([list[5]], [list[22]])
  assert.equal(pair.pairs.length, 1)
  assert.equal(pair.jobs.length, 2)
  assert.deepEqual(
    pair.jobs.map((j) => j.half),
    [1, 2],
  )
  assert.equal(f([list[5]], [list[21]]).jobs.length, 0)
})
const team = (...ids) => ids.map((id) => makeMember(String(id)))
test('Expies are allowed, multiple paths are exclusive and conflicts are checked across full teams', () => {
  assert.equal(conflict(team(1001, 1002, 8008), team(1413, 1213)), undefined)
  assert.equal(conflict(team(1001, 1002, 8008), team(1413, 1224)), 'hero')
  assert.equal(conflict(team(1001, 1002, 8008), team(8001, 1213)), 'hero')
  const inventory = parseShowcase(output(avatar(1102), avatar(1002)), catalog)
  const [a, b] = team(1102, 1002).map((m) => fromInventory(inventory, catalog, m))
  assert.equal(conflict([a], [b]), undefined)
  assert.equal(conflict([a], [{ ...b, coneSource: a.coneSource }]), 'cone')
  assert.equal(
    conflict(
      [{ ...a, coneSource: { ...a.coneSource, copyId: 'C1' } }],
      [{ ...b, coneSource: { ...b.coneSource, copyId: 'C1' } }],
    ),
    'cone',
  )
  b.relics.items[0].id = a.relics.items[0].id
  assert.equal(conflict([a], [b]), 'relic')
})
test('Only a changed off-party Aha base can add another job for the same team and node', () => {
  const fake = (id, key) => ({ name: key, key, team: team(id) })
  const left = [fake(1502, 'a'), fake(1102, 'b')]
  const right = [fake(1511, 'c'), fake(1511, 'd'), fake(1105, 'e')]
  right[0].team[0].lightcone = null
  right[1].team[0].lightcone = { id: '23065', superimposition: 5 }
  const cfg = { ...defaults, aha: 'S1' }
  const off = f(left, right)
  assert.equal(off.pairs.length, 6)
  assert.equal(off.jobs.length, 5)
  const { pairs, jobs } = f(left, right, cfg)
  assert.equal(pairs.length, 6)
  assert.equal(jobs.length, 7)
  assert.deepEqual(
    jobs
      .filter((x) => x.candidate.key === 'a')
      .map((x) => x.profile.options.aha)
      .sort(),
    ['S1', 'S5', 'owned'],
  )
  assert.equal(jobs.filter((x) => x.candidate.key === 'b').length, 1)
  assert.ok(jobs.filter((x) => x.half === 2).every((x) => x.profile.options.aha === 'off'))
  assert.equal(right[1].team[0].lightcone.superimposition, 5)
})
test('Pairs share the overall cycle goal, with elapsed AV only a tiebreaker. No star for untested survival', () => {
  for (const [cycles, left, met] of [
    [0, 30, 2],
    [10, 20, 2],
    [11, 19, 1],
    [20, 10, 1],
    [21, 9, 0],
    [30, 0, 0],
  ]) {
    assert.deepEqual(classifyTime(cycles), { remaining: left, met })
  }
  const score = (spentCycles, reachedAt, progress = 1) => ({ spentCycles, reachedAt, progress })
  const a = combined(score(9, 1200), score(1, 310))
  const b = combined(score(6, 800), score(5, 650))
  const c = combined(score(6, 800), score(4, 600))
  const d = combined(score(0, 0), score(null, null, 0.7))
  const e = combined(score(0, 0), score(null, null, 0.9))
  const g = combined(score(null, null, 0.95), score(null, null, 0.99))
  assert.equal(a.cycles, 10)
  assert.equal(a.av, 1510)
  assert.equal(a.time.met, 2)
  assert.equal(d.time, null)
  assert.equal(d.av, null)
  assert.equal(d.completed, 1)
  assert.deepEqual([a, b, c, d, e, g].toSorted(comparePairs), [c, a, b, e, d, g])
})
test('A full batch runs at most twice concurrently and never submits unsuited pairs', async () => {
  const plan = f(list.slice(0, 5), list.slice(4, 8))
  const controller = new AbortController()
  let pending = 0,
    peak = 0
  const calls = new Set(),
    progress = []
  const rows = await evaluateFloor(
    plan,
    controller.signal,
    async (job) => {
      calls.add(job)
      pending++
      peak = Math.max(pending, peak)
      await new Promise((resolve) => setImmediate(resolve))
      pending--
      return { spentCycles: 1, reachedAt: 100 + job.index, progress: 1 }
    },
    (n) => progress.push(n),
  )
  assert.equal(calls.size, plan.jobs.length)
  assert.equal(peak, 2)
  assert.equal(rows.length, plan.pairs.length)
  assert.equal(progress.at(-1), plan.jobs.length)
  assert.ok(rows.every(({ score }, i) => i === 0 || comparePairs(rows[i - 1].score, score) <= 0))
  let started = 0
  await assert.rejects(
    evaluateFloor(
      plan,
      controller.signal,
      async () => {
        started++
        await new Promise((resolve) => setImmediate(resolve))
        controller.abort()
      },
      () => {},
    ),
    { name: 'AbortError' },
  )
  assert.equal(started, 2)
})

test('The earliest lethal hit preserves AV zero and team order when targets are hit together', async () => {
  const { firstLethal } = await import('../shared/objective.js')
  assert.equal(firstLethal([]), undefined)
  assert.equal(firstLethal([{ charId: '1015' }, { charId: '1508', received: { taken: 5 } }]), undefined)
  const hit = (charId, av) => ({ charId, received: { firstLethal: av } })
  assert.deepEqual(firstLethal([hit('1015', 1), hit('1508', 0), hit('1501', 0)]), { charId: '1508', av: 0 })
})
// Legacy reports selected individual bosses through scriptAttack. Keep
// their numerical benchmarks while testing active first waves separately.
function priorJobs(...args) {
  const plan = f(...args)
  for (const job of plan.jobs) delete job.profile.enemy.attacks
  return plan
}
test('Legacy 12.1 Archer reaches the damage goal after lethal hits. Ranking, node and full replay agree', async () => {
  const { clearNode, run, rank } = await import('../server/model.js')
  const { jobs } = priorJobs([list[22]], [list[5]])
  const [a, b] = jobs.map((x) => x.profile)
  const full = run(a)
  const result = clearNode(a)
  const rows = rank(a, 0, [a.team[0]]).rows
  assert.equal(result.total, full.total)
  assert.equal(result.spentCycles, 2)
  assert.deepEqual(result.rotation, full.rotation)
  const lethal = full.byMember.filter((m) => m.received?.firstLethal != null)
  assert.deepEqual(
    lethal.slice(0, 2).map((m) => m.charId),
    ['1015', '1508'],
  )
  const av = lethal[0].received.firstLethal
  assert.ok(Math.abs(av - 281.3027161766972) < 1e-6)
  assert.equal(av, lethal[1].received.firstLethal)
  for (const entry of [result, ...rows]) assert.deepEqual(entry.firstLethal, { charId: '1015', av })
  assert.equal('firstLethal' in clearNode(b), false)
  const reversed = priorJobs([list[5]], [list[22]]).jobs
  assert.equal('firstLethal' in clearNode(reversed[0].profile), false)
  const profile = reversed[1].profile
  const right = clearNode(profile)
  assert.equal(right.firstLethal, undefined)
  assert.equal(right.spentCycles, 2)
  const firstEnhanced = run(profile).timeline.find(
    (e) => e.wave === 2 && e.charId === '1508' && e.action === 'E+' && e.glory,
  )
  assert.equal(firstEnhanced.glory, 2)
  assert.equal(firstEnhanced.warArmor[2], 8)
  // The same team is vulnerable with real target selection. In attempt
  // one, Rin falls at preparation and Archer during the next volley.
  const { attempt } = await import('../server/trials.js')
  const unlucky = attempt({ profile, seed: 73102, index: 0 })
  for (const [id, skill] of [
    ['1508', 5],
    ['1015', 14],
  ]) {
    const at = unlucky.byMember.find((m) => m.charId === id).received.firstLethal
    const shot = unlucky.timeline.find(
      (x) => x.nikador === skill && x.incoming?.some((t) => t.charId === id && t.damage.lethal),
    )
    assert.ok(shot && Math.abs(shot.av - at) < 0.01)
  }
  for (const { profile } of priorJobs([list[5]], [list[22]], { ...defaults, nikador: false }).jobs)
    assert.equal('firstLethal' in clearNode(profile), false)
  for (const { profile } of priorJobs([list[5]], [list[15]]).jobs)
    assert.equal('firstLethal' in clearNode(profile), false)
})
test('The pair list defaults to no lethal hit, damage-only ordering remains available', async () => {
  const { comparePerformance } = await import('../web/floor.ts')
  const later = { spentCycles: 2, reachedAt: 355, progress: 1 }
  const faster = { spentCycles: 0, reachedAt: 70, progress: 1, firstLethal: { charId: '1015', av: 0 } }
  const timedOut = { spentCycles: null, reachedAt: null, progress: 0.98 }
  const caution = combined(faster, later)
  const smooth = combined(later, later)
  const unfinished = combined(later, timedOut)
  assert.equal(caution.unsafe, 1)
  assert.equal(combined(faster, faster).unsafe, 2)
  assert.equal(smooth.unsafe, 0)
  const choices = [unfinished, caution, smooth]
  assert.deepEqual(choices.toSorted(comparePairs), [smooth, unfinished, caution])
  assert.deepEqual(choices.toSorted(comparePerformance), [caution, smooth, unfinished])
})

test('two Archers killed by the Rebel each cost the Gryphon HP without hero damage or kill energy', async () => {
  const { run } = await import('../server/model.js')
  const { inspectReport } = await import('../tools/inspect-report.mjs')
  const profile = structuredClone(f([list[5]], [list[22]]).jobs[0].profile)
  // E2 Aha puts both Archers in lethal range of the first Get Hyped.
  profile.team.find((m) => m.charId === '1511').eidolon = 2
  const r = run(profile)
  const fallen = r.timeline.filter((e) => e.defeat?.code === 'hype')
  assert.equal(fallen.length, 2)
  assert.equal(new Set(fallen.map((e) => e.position)).size, 2)
  const source = r.timeline.find((x) => x.hype?.kind === 'elation')
  assert.equal(source.damage, 0)
  for (const e of fallen) {
    assert.equal(source.av, e.av)
    assert.ok(source.hype.impacts.some((i) => i.position === e.position && i.paid > 0))
    assert.equal(e.charId, null)
    assert.equal(e.defeat.energy, 0)
    assert.equal(e.defeat.archerLoss.owner, 1)
    assert.equal(e.defeat.archerLoss.amount, 0.12 * 3718531)
  }
  inspectReport(r, profile)
})

test('12.2 floor option switches off Nikador damage without changing copies or the 12.1 profile', async () => {
  const { run } = await import('../server/model.js')
  const plan = (nikador) => f([list[5]], [list[22]], { ...defaults, nikador }).jobs.map((j) => j.profile)
  const [a, b] = plan(false)
  const [left, right] = plan(true)
  assert.deepEqual(a, left)
  assert.equal(b.enemy.nextWave.foes[0].scriptAttack, undefined)
  assert.equal(b.enemy.nextWave.foes[0].copies, true)
  assert.equal(right.enemy.nextWave.foes[0].scriptAttack, 625.5117)
  const old = run(b)
  const release = old.timeline.flatMap((e) => e.devour ?? []).find((d) => d.kind === 'release')
  assert.equal(release?.beneficiary, '1015')
  assert.equal(release.reward, 500)
  assert.equal(old.spentCycles, 2)
  assert.ok(Math.abs(old.reachedAt - 466.81030153164926) < 1e-5)
  assert.ok(old.timeline.some((x) => x.wave === 1 && x.incoming))
  assert.ok(old.timeline.every((x) => x.wave !== 2 || !x.incoming))
  const snapshot = structuredClone(b)
  delete snapshot.enemy.attacks
  const legacy = run(snapshot)
  assert.ok(Math.abs(legacy.reachedAt - 528.967390892155) < 1e-5)
  assert.ok(legacy.timeline.every((x) => !x.incoming))
  assert.ok(run(right).timeline.some((e) => e.nikador === 14))
})

test('all four captured is a loss, even without a lethal hit, and counted only once per side', () => {
  const ok = { spentCycles: 1, reachedAt: 155, progress: 1 }
  const late = { spentCycles: null, reachedAt: null, progress: 0.7 }
  const caught = { ...late, progress: 0.99, dreamWipe: 0 }
  assert.equal(combined(caught, ok).unsafe, 1)
  assert.equal(combined(caught, { ...caught, firstLethal: { charId: '1102' } }).unsafe, 2)
  assert.ok(comparePairs(combined(late, ok), combined(caught, ok)) < 0)
})
