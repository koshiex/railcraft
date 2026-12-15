// Damage and toughness fractions from the Notes for the relevant abilities:
// https://honkai-star-rail.fandom.com/wiki/Damage#Hit_Split
// and the individual character pages under /wiki/ (e.g. Dan_Heng, Seele,
// Himeko, Firefly, Jing_Yuan, Kafka). Keys refer to the in-game ability,
// not to the damage type, which can be changed by Eidolons.
const half = [50, 50],
  third = [33, 33, 34],
  quarter = [25, 25, 25, 25],
  last = [30, 70]
const air = [10, 10, 10, 70],
  sam = [15, 15, 15, 15, 40]
export const fractions = {
  1002: { basic: [45, 55], skill: [30, 15, 15, 40] },
  1003: { basic: [40, 60], skill: [20, 20, 5, 5, 5, 5, 40] },
  1004: { ult: [10, 90] },
  1005: { basic: half, skill: [20, 30, 50] },
  1006: { basic: [25, 25, 50] },
  1008: { basic: last },
  1013: { skill: last },
  1014: { skill: air },
  1015: { basic: [30, 35, 35], ult: [...Array(14).fill(4), 44] },
  1102: { basic: last, skill: [20, 10, 10, 60] },
  1104: { basic: half, skill: [15, 35, 50] },
  1106: { basic: half },
  1108: { basic: [30, 30, 40], ult: quarter },
  1202: { basic: last },
  1203: { basic: [30, 30, 40] },
  1204: { basic: [45, 55], skill: [40, 30, 30] },
  1205: { basic: half, enhancedBasic: half },
  1209: { basic: [50, 25, 25], skill: quarter },
  1212: { basic: last, enhancedSkill: [10, 10, 10, 20, 50] },
  1217: { basic: [20, 20, 20, 40] },
  1220: { basic: [20, 20, 60], skill: [34, 33, 33] },
  1223: { skill: [15, 15, 70] },
  1301: { basic: half, enhancedBasic: [25, 15, 60] },
  1308: { skill: air },
  1309: { basic: third },
  1310: { skill: [40, 60], enhancedBasic: sam, enhancedSkill: sam },
  1402: { basic: [20, 20, 60] },
  1404: { godslayer: half },
  1406: { skill: [10, 10, 10, 10, 10, 50] },
  1407: { basic: [20, 80] },
  1408: { basic: last },
  1410: { basic: half },
  1415: { basic: last },
  1502: { basic: quarter },
  1504: { ult: Array(20).fill(5) },
}
// For Blast attacks only the primary target is split where the side has
// one impact. Align the side impacts to the end of the main animation.
// If no secondary timing is available, adjacent hits follow the main split.
const sides = { 1003: [20, 20, 0, 0, 0, 0, 60], 1005: [0, 0, 100], 1205: [0, 100] }

export function perTargetWeights(shares, targets) {
  if (targets < 1) return
  if (targets === 1) return shares
  return shares.flatMap((v) => Array(targets).fill(v / targets))
}

export function splitAttack(st, ctx, i, rs) {
  const id = ctx.members[i].charId
  const main = fractions[id]?.[rs.slot]
  const bar = rs.toughness
  if (!main || bar?.parts || !bar || !rs.id || (!bar.main && !bar.aoe) || bar.random) return rs
  const direct = rs.hits.filter((h) => !h.trigger && h.dmgType !== 'dot')
  if (
    !direct.length ||
    direct.length > 2 ||
    direct[0].count !== 1 ||
    direct[0].additional ||
    (direct[1] && (direct[1].target !== 'adjacent' || direct[1].count !== 1))
  )
    return rs
  const near = direct[1] ? (sides[id] ?? main) : null
  // Fixed bar: preserve one damage receipt per target group. Independent
  // rolls keep their weights even if Swordplay modifies damage between hits.
  // HP-conditional bonuses (e.g. Seele E1, Cruising in the Stellar Sea)
  // can turn on partway through a skill even if the bar is locked.
  if (
    !ctx.hasEnemyHP &&
    !(st.rng && ctx.members[i].hooks.onBeforeHit) &&
    (ctx.enemyCfg.allowBreak === false ||
      ctx.enemyCfg.alwaysBroken ||
      (st.enemy.broken && !st.shared.exo && st.enemy.sides.every((e) => e.broken && !e.exo)))
  ) {
    const hits = direct.map((h, j) => {
      const shares = (j ? near : main).filter(Boolean).map((n) => n / 100)
      return shares.length > 1 ? { ...h, shares } : h
    })
    return { ...rs, hits }
  }

  const parts = main.map((n, k) => {
    const w = n / 100
    const adjacent = (near?.[k] ?? n) / 100
    const hits = []
    for (const h of direct) {
      const scale = h.target === 'adjacent' ? adjacent : w
      if (!scale) continue
      const part = { ...h, mult: h.mult * scale }
      if (h.extraStat) part.extraMult = h.extraMult * scale
      if (h.hpCap) part.hpCap = h.hpCap * scale
      hits.push(part)
    }
    return {
      main: (bar.main ?? 0) * w,
      aoe: (bar.aoe ?? 0) * w,
      adjacent: (bar.adjacent ?? 0) * adjacent,
      hits,
    }
  })
  return { ...rs, toughness: { ...bar, parts } }
}
