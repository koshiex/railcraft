// Invented Battle Records detail cards. Same 6 legal pieces as showcase.js.
// Only the displayed stats are available, with SPD truncated to an integer.
export const records = (...heroes) => ({
  retcode: 0,
  message: 'test-private',
  data: { uid: '985761234', nickname: 'test-private', avatar_list: heroes },
})
export function card(id = 1102) {
  const property = (property_type, value, times = 0) => ({ property_type, value, times })
  const all = [61081, 61082, 61083, 61084, 63095, 63096].map((id, i) => ({
    id,
    pos: i + 1,
    rarity: 5,
    level: 15,
    main_property: property(
      [27, 29, 52, 34, 22, 54][i],
      ['705', '352', '32.4%', '54.0%', '38.8%', '19.4%'][i],
    ),
    properties: [
      property(51, '4', 2),
      property(31, '33', 2),
      property(53, '16.2%', 3),
      property(32, '4.3%', 1),
    ],
  }))
  const skills = [1, 2, 3, 4, 7, 101, 102, 103, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210].map(
    (n, i) => ({
      point_id: String(id * 1000 + n),
      level: [6, 10, 9, 8][i] ?? 1,
      is_activated: true,
      is_rank_work: false,
    }),
  )
  return {
    id,
    level: 80,
    rank: 0,
    name: 'test-private',
    equip: { id: 23001, level: 80, rank: 2, name: 'test-private' },
    skills: skills.reverse(),
    relics: all.slice(0, 4),
    ornaments: all.slice(4),
    servant_detail: { servant_id: '0', servant_skills: [] },
  }
}
