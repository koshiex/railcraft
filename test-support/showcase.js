// Synthetic wire records. https://pkg.go.dev/github.com/kirinyoku/enkanetwork-go/client/hsr
// https://starrail.vercel.app/api/class/RelicSubStat
export const output = (...avatars) => ({ detailInfo: { avatarDetailList: avatars } })
export function avatar(avatarId = 1102, enhanced = false) {
  const prefix = (avatarId + (enhanced ? 10000 : 0)) * 1000
  const skillTreeList = [1, 2, 3, 4, 7, 101, 102, 103, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210]
    .map((id, i) => ({ pointId: prefix + id, level: [6, 10, 9, 8][i] ?? 1 }))
    .reverse()
  const relicList = [61081, 61082, 61083, 61084, 63095, 63096].map((tid, index) => ({
    tid,
    mainAffixId: [1, 1, 4, 3, 9, 2][index],
    type: index + 1,
    level: 15,
    subAffixList: [
      { affixId: 7, cnt: 2, step: 1 },
      { affixId: 3, cnt: 2 },
      { affixId: 9, cnt: 3, step: 1 },
      { affixId: 4, cnt: 1, step: 2 },
    ],
    _flat: { setId: 999, props: [{ type: 'SpeedDelta', value: 12345 }] },
  }))
  return {
    avatarId,
    rank: 5,
    level: 80,
    promotion: 6,
    enhancedId: enhanced ? 1 : 0,
    skillTreeList,
    equipment: { tid: 23001, level: 80, promotion: 6, rank: 2 },
    relicList,
  }
}
