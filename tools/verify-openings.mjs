// Every legal ordered pair, including free casts, heals and enemy debuffs
// that notify allies before the first player decision.
import { catalog, presets, makeMember } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { identity } from '../shared/schema.js'
import { DATA, OVERRIDES, normalizeConfig } from '../vendor/engine2/index.js'
import { advance, buildContext, initialState, startBattle } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

const base = presets[0].profile
const roster = catalog.characters.map(({ id }) => ({ ...makeMember(id), eidolon: 6 }))
let cases = 0
let failures = 0

function checkNumbers(value, path) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw Error(path + ' = ' + value)
  if (value && typeof value === 'object')
    for (const [key, v] of Object.entries(value)) checkNumbers(v, path + '.' + key)
}

for (const a of roster) {
  for (const b of roster) {
    if (identity(a.charId) === identity(b.charId)) continue
    for (const techniques of [true, false]) {
      cases++
      try {
        const config = configuration({
          ...base,
          team: [a, b],
          options: { ...base.options, techniques },
        })
        const ctx = buildContext(DATA, normalizeConfig(config), OVERRIDES)
        const state = initialState(ctx)
        if (techniques) state.rng = randomState(12345, cases)
        startBattle(state, ctx)
        checkNumbers(state.custom, 'passives')
        advance(state, ctx)
        checkNumbers(state.units, 'units')
        checkNumbers(state.custom, 'after')
        checkNumbers([state.av, state.sp, state.dmg], 'clock, SP, damage')
      } catch (e) {
        if (++failures <= 10) console.error(a.charId, b.charId, { techniques }, e.message)
      }
    }
  }
}
console.log({ cases, failures })
if (failures) process.exitCode = 1
