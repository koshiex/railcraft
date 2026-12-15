// Run a reproducible corpus through the public model, including its validators.
// This is a consistency/coverage check. Numeric game references live in test/.
import { inspectReport } from './inspect-report.mjs'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { run } from '../server/model.js'
import { identity } from '../shared/schema.js'

let seed = 1
function random(n) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return Math.floor((seed / 4294967296) * n)
}
const ids = catalog.characters.map((c) => c.id)
const target = catalog.enemies.at(-1)
const base = presets[0].profile
const hits = { target: 'all', hpLoss: 0.13, energy: 10 }
let count = 0
let failures = 0
let maxDrift = 0
function check(p) {
  count++
  try {
    maxDrift = Math.max(maxDrift, inspectReport(run(p)))
  } catch (err) {
    failures++
    console.error(
      {
        index: count,
        team: p.team.map((m) => m.charId + ' E' + m.eidolon),
        enemy: p.enemy.name,
        count: p.enemy.count,
        techniques: p.options.techniques,
      },
      err.message,
    )
  }
}
function scenario(profile, eidolon, techniques, enemy, cycles = 3) {
  check({
    ...profile,
    enemy,
    team: profile.team.map((m) => ({ ...m, eidolon })),
    battle: { ...profile.battle, cycles },
    options: { ...profile.options, techniques, beamWidth: 4 },
  })
}
for (const id of ids) {
  for (const e of [0, 6])
    for (const tech of [false, true]) {
      scenario({ ...base, team: [makeMember(id)] }, e, tech, {
        ...target,
        count: e ? 3 : 1,
        toughness: 30,
        ...(tech ? { incoming: hits } : {}),
      })
    }
}
for (const { profile } of presets) {
  for (const e of [0, 6])
    for (const tech of [true, false])
      for (const n of [1, 3, 5]) {
        scenario(profile, e, tech, { ...profile.enemy, count: n }, 5)
      }
}
for (let n = 0; n < 200; n++) {
  const team = []
  while (team.length < 4) {
    const id = ids[random(ids.length)]
    if (!team.some((m) => identity(m.charId) === identity(id))) team.push(makeMember(id))
  }
  const enemy = {
    ...catalog.enemies[random(catalog.enemies.length)],
    count: random(5) + 1,
    ...(n % 2 ? { incoming: hits } : {}),
  }
  if (n % 3 === 1) enemy.maxHp = 100000
  scenario({ ...base, team }, random(7), !!random(2), enemy)
}
console.log({
  cases: count,
  characters: ids.length,
  presets: presets.length,
  failures,
  maxDrift: Math.round(maxDrift * 100) / 100,
})
process.exitCode = failures ? 1 : 0
