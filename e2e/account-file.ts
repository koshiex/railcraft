const roster = [
  ['1102', '23001'],
  ['1101', '23003'],
  ['1106', '21015'],
  ['1217', '23017'],
  ['1310', '23025'],
  ['1303', '23019'],
  ['8005', '21056'],
  ['1301', '21035'],
]
export function scanner(extra = false) {
  const gear = [
    ['102', 'Head', 'HP'],
    ['102', 'Hands', 'ATK'],
    ['114', 'Body', 'CRIT Rate'],
    ['114', 'Feet', 'SPD'],
    ['309', 'Planar Sphere', 'Quantum DMG Boost'],
    ['309', 'Link Rope', 'Energy Regeneration Rate'],
  ]
  const relics = roster.flatMap(([location]) =>
    gear.map(([set_id, slot, mainstat], i) => ({
      _uid: 'piece_' + location + '_' + i,
      set_id,
      slot,
      mainstat,
      location,
      level: 15,
      rarity: 5,
      lock: false,
      substats: [
        { key: 'DEF', value: 33 },
        { key: 'ATK_', value: 8.6 },
        { key: 'CRIT DMG_', value: 11 },
        { key: 'Effect RES_', value: 6.9 },
      ],
    })),
  )
  const [rope] = relics.splice(5, 1)
  if (extra) {
    relics.splice(10, 1)
    relics.push(
      { ...rope, location: '', _uid: 'spare' },
      { ...rope, location: '', lock: true, _uid: 'locked' },
    )
  }
  return {
    source: 'HSR-Scanner',
    version: 4,
    metadata: { uid: 'private-account' },
    relics,
    characters: roster.map(([id]) => ({
      id,
      level: 80,
      ascension: 6,
      eidolon: 0,
      skills: { basic: 6, skill: 10, ult: 10, talent: 10 },
    })),
    light_cones: roster.map(([location, id]) => ({
      location,
      id,
      level: 80,
      ascension: 6,
      superimposition: 1,
    })),
  }
}
