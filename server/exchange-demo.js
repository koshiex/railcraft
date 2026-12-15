import { SLOTS, subValue } from '../shared/inventory.js'

// An illustrative, legal 24-piece equipment pool. Changing the gear of
// one pair at a time gets stuck at the starting build on this target.
export function exchangeDemo(member, dummy) {
  const ids = ['1102', '1002', '1202', '1101']
  const heads = [
    { spd: 8, atkPct: 0.07776, critRate: 0.02916, critDmg: 0.11664 },
    { atkPct: 0.11664, critRate: 0.05832, critDmg: 0.17496, atk: 19.051896 },
    { atk: 76.207584, atkPct: 0.11664, critRate: 0.02916, critDmg: 0.05832 },
    { spd: 12, def: 19.051896, hpPct: 0.03888, defPct: 0.0486 },
  ]
  const team = ids.map((id, i) => {
    const m = member(id)
    const lightcone = { id: ['23001', '20000', '20005', '23003'][i], superimposition: 1 }
    return {
      ...m,
      lightcone,
      coneSource: { ...lightcone, owner: id, locked: false },
      relics: {
        items: SLOTS.map((slot, j) => ({
          id: 'demo_' + id + '_' + slot,
          slot,
          setId: j < 4 ? '102' : '309',
          rarity: 5,
          level: 15,
          main: ['hp', 'atk', 'critRate', 'atkPct', 'atkPct', 'atkPct'][j],
          owner: id,
          locked: false,
          subStats: !j
            ? heads[i]
            : { hpPct: 0.08208, critDmg: 0.11664, effectRes: subValue('effectRes', 2, i), def: 35.986915 },
        })),
      },
      policy: {
        ...m.policy,
        mode: 'sequence',
        sequence: i === 2 ? 'EA' : 'E',
        ultMode: 'off',
        buffTarget: i >= 2 ? ids[3 - i] : null,
      },
    }
  })
  return {
    version: 1,
    team,
    enemy: {
      ...dummy,
      name: 'Тренировочная цель',
      level: 80,
      spd: 50,
      toughness: 180,
      weak: [],
      mode: 'locked',
    },
    battle: { cycles: 2, startSP: 3, startEnergyPct: 0 },
    options: { critMode: 'expected', beamWidth: 1, techniques: false, ignoreConditions: true },
  }
}
