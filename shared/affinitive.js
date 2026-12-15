// AvatarExRankConfig, HSR 4.7. An ordinary rank number and an EX rank
// ID can coincide. Only use a dedicated, source-specific field.
export const affinities = {
  1204: {
    id: 120401,
    params: [1, 2.4, 6, 12, 4, 20],
    detail:
      'Повелитель молний накапливает до 30 ударов. При достижении предела он действует сразу. Навык и сверхспособность дают дополнительные удары.',
  },
  1213: {
    id: 121301,
    params: [5, 5, 1, 2.4, 1, 3],
    split: [0.16, 0.16, 0.16, 0.16, 0.16, 0.2],
    stance: 30,
    energy: 5,
    detail:
      'После расхода пяти очков навыков отрядом герой получает усиление и атакует всех противников. Чешуя дракона тоже идёт в счёт.',
  },
  1308: {
    id: 130801,
    params: [3, 1, 1, 0.8],
    stance: 30,
    bounces: 6,
    detail:
      'После атаки союзника по цели с Багровым узлом Ахерон наносит дополнительный урон сверхспособности. Срабатывание восстанавливается в начале её хода.',
  },
}
export function affinity(id) {
  return Object.hasOwn(affinities, id) ? affinities[id] : undefined
}
export function scanRank(id, value) {
  if (value === undefined) return {}
  const info = affinity(id)
  if (!Array.isArray(value)) return { invalid: true }
  if (!value.length) return info ? { affinitive: false } : {}
  if (!info || !value.includes(info.id)) return { invalid: true }
  return { affinitive: true, invalid: value.length !== 1 }
}
export function fribbelsRank(id, value) {
  if (value == null) return {}
  if (!Number.isSafeInteger(value) || value < 0) return { invalid: true }
  if (!affinity(id)) return { invalid: value !== 0 }
  return { affinitive: value % 2 === 1, invalid: value > 1 }
}

export function rankText(m) {
  return (
    'E' + m.eidolon + (m.affinitive ? ' · EX1' : m.affinitive == null && affinity(m.charId) ? ' · EX?' : '')
  )
}
