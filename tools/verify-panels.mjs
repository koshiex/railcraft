import { catalog, presets } from '../server/catalog.js'
import { preview } from '../server/model.js'

// Independent reconstruction using StarRailRes sheet properties. Avoid using
// the engine's effect parser, raw skill description, substat tables or hooks.
// Manual relic cases below use a known 5★ +15 set without substat rolls.
function sheet(values, properties, element, equipped) {
  const bag = {}
  for (const { type, value } of properties) bag[type] = (bag[type] ?? 0) + value
  const get = (k) => bag[k] ?? 0
  const base = (key) =>
    values.reduce((sum, row) => {
      const v = row[key]
      return sum + (v ? v.base + 79 * v.step : 0)
    }, 0)
  return {
    hp: base('hp') * (1 + get('HPAddedRatio')) + (equipped ? 705.6 : 0),
    atk: base('atk') * (1 + get('AttackAddedRatio')) + (equipped ? 352.8 : 0),
    def: base('def') * (1 + get('DefenceAddedRatio')),
    spd:
      (base('spd') + get('BaseSpeed')) * (1 + get('SpeedAddedRatio')) +
      get('SpeedDelta') +
      (equipped ? 25.032 : 0),
    critRate: base('crit_rate') + get('CriticalChanceBase') + (equipped ? 0.324 : 0),
    critDmg: base('crit_dmg') + get('CriticalDamageBase'),
    effectHitRate: get('StatusProbabilityBase'),
    effectRes: get('StatusResistanceBase'),
    outgoingHeal: get('HealRatioBase'),
    breakEffect: get('BreakDamageAddedRatioBase'),
    energyRegen: get('SPRatioBase') + (equipped ? 0.1944 : 0),
    elation: get('ElationDamageAddedRatioBase'),
    elementDmg: get(element + 'AddedRatio') + get('AllDamageTypeAddedRatio') + (equipped ? 0.3888 : 0),
  }
}
export function verifyPanels({ trees, characters, promotions, cones, ranks, sets }, check) {
  let cases = 0
  const traces = new Map(
    catalog.characters.map((c) => {
      const nodes = characters[c.id].skill_trees
      const enhanced = nodes.some((k) => k.startsWith('1' + c.id) && k.length === 8)
      return [
        c.id,
        nodes.filter((k) => k.length === (enhanced ? 8 : 7)).flatMap((k) => trees[k].levels[0].properties),
      ]
    }),
  )
  function verify(c, lightcone = null, relics = null) {
    const member = { ...c.member, lightcone, relics, eidolon: cases % 2 === 0 ? 0 : 6, statOverrides: {} }
    const { panel } = preview({ ...presets[0].profile, team: [member] }, 0)
    const values = [promotions[c.id].values.at(-1)]
    const properties = [...traces.get(c.id)]
    const key = [c.id, member.eidolon]
    if (lightcone) {
      values.push(cones[lightcone.id].values.at(-1))
      properties.push(...ranks[lightcone.id].properties[lightcone.superimposition - 1])
      key.push(lightcone.id, lightcone.superimposition)
    }
    if (relics) {
      for (const id of [relics.set4, relics.set2]) properties.push(...sets[id].properties.flat())
      key.push(relics.set4, relics.set2)
    }
    const expected = sheet(values, properties, c.element, !!relics)
    for (const [stat, n] of Object.entries(expected)) {
      const tolerance = ['hp', 'atk', 'def'].includes(stat) ? 0.001 : 0.0001
      check('panelValues', key.join('/') + ' ' + stat, panel[stat], n, tolerance)
    }
    cases++
  }
  for (const c of catalog.characters) {
    verify(c)
    for (const l of catalog.lightcones.filter((l) => l.path === c.path)) {
      for (let rank = 1; rank <= 5; rank++) verify(c, { id: l.id, superimposition: rank })
    }
  }
  const cavern = catalog.relics.filter((r) => r.kind === 'cavern')
  const planar = catalog.relics.filter((r) => r.kind === 'planar')
  for (const main of cavern)
    for (const pair of planar) {
      const c = catalog.characters[cases % catalog.characters.length]
      const mainStats = {
        body: 'critRate',
        feet: 'spd',
        sphere: 'dmgBonus_' + c.element,
        rope: 'energyRegen',
      }
      verify(c, c.member.lightcone, { set4: main.id, set2: pair.id, mainStats, subStats: {} })
    }
  return cases
}
