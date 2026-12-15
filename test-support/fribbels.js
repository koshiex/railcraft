// Synthetic six-piece loadout. Percentages here are percentage points.
const items = [
  [
    'Head',
    'HP',
    705.6,
    15,
    [
      ['SPD', 2, 1, 0, 0],
      ['CRIT Rate', 8.748, 0, 3, 0],
      ['CRIT DMG', 16.848, 1, 2, 0],
      ['ATK%', 7.344, 1, 1, 0],
    ],
  ],
  [
    'Hands',
    'ATK',
    352.8,
    15,
    [
      ['SPD', 5.2, 0, 0, 2],
      ['HP', 80.44135, 0, 1, 1],
      ['CRIT DMG', 11.664, 0, 2, 0],
      ['DEF%', 9.18, 1, 1, 0],
    ],
  ],
  [
    'Body',
    'CRIT DMG',
    64.8,
    15,
    [
      ['SPD', 2.3, 0, 1, 0],
      ['HP%', 8.208, 0, 1, 1],
      ['CRIT Rate', 10.368, 4, 0, 0],
      ['DEF', 21.16877, 0, 0, 1],
    ],
  ],
  [
    'Feet',
    'SPD',
    25.032,
    15,
    [
      ['CRIT Rate', 9.072, 0, 2, 1],
      ['CRIT DMG', 16.848, 1, 2, 0],
      ['DEF%', 9.72, 0, 2, 0],
      ['ATK%', 4.32, 0, 0, 1],
    ],
  ],
  [
    'PlanarSphere',
    'Ice DMG Boost',
    38.8803,
    15,
    [
      ['SPD', 7.2, 0, 2, 1],
      ['HP%', 6.912, 2, 0, 0],
      ['CRIT Rate', 2.916, 0, 1, 0],
      ['CRIT DMG', 17.496, 0, 3, 0],
    ],
  ],
  [
    'LinkRope',
    'HP%',
    35.9424,
    12,
    [
      ['SPD', 4.3, 1, 1, 0],
      ['CRIT Rate', 2.592, 1, 0, 0],
      ['CRIT DMG', 17.496, 0, 3, 0],
      ['DEF%', 4.86, 0, 1, 0],
    ],
  ],
]
export function save(owners = ['1212b1']) {
  const characters = owners.map((id) => ({
    id,
    form: {
      characterId: id,
      characterEidolon: 1,
      characterLevel: 80,
      lightCone: '23014',
      lightConeLevel: 80,
      lightConeSuperimposition: 1,
    },
    equipped: Object.fromEntries(items.map(([part]) => [part, id + '_' + part])),
  }))
  return {
    version: 'v4.8.1',
    characters,
    scoringMetadataOverrides: { '1212b1': { traces: { deactivated: ['11212202'] } } },
    relics: owners.flatMap((id) =>
      items.map(([part, stat, value, enhance, lines], i) => ({
        id: id + '_' + part,
        part,
        set: i < 4 ? 'Genius of Brilliant Stars' : 'Rutilant Arena',
        enhance,
        grade: 5,
        verified: true,
        main: { stat, value },
        substats: lines.map(([stat, value, low, mid, high]) => ({
          stat,
          value,
          addedRolls: low + mid + high - 1,
          rolls: { low, mid, high },
        })),
        equippedBy: id,
      })),
    ),
  }
}
