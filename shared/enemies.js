import data from './enemy-skills.json' with { type: 'json' }

// HardLevelGroup 1 ends at 100. For the optional level 120 ordinary
// character sheet keep its separate public reference point. Group 3’s
// level 120 HP belongs to a different difficulty.
const hpScale = [...data.hp, 1455.360722]
// https://honkai-star-rail.fandom.com/wiki/Effect_RES
// https://honkai-star-rail.fandom.com/wiki/Voidranger%3A_Reaver
export function enemyStats(source, level, hall = false, hpMultiplier = 1) {
  if (!source || !Number.isInteger(level) || level < 1 || (level > 100 && level !== 120)) return null
  // SpeedRatio first changes at 66, not 65 in this snapshot. Only
  // the group 3 level-120 row has the extra 10 points of Effect RES.
  const index = level === 120 ? 100 : level - 1
  const resist = data.effectRes[hall ? index : Math.min(99, index)]
  return {
    spd: Math.round(source.speedBase * data.speed[index] * 100) / 100,
    effectRes: Math.round(1000 * (source.resBase + resist)) / 1000,
    maxHp: Math.round(source.hpBase * hpMultiplier * (hall ? data.hallHp : hpScale)[index]),
  }
}
