// A row is one normal turn. Skills within the row are separate actions:
// each can provoke a counter, but a turn-duration effect ticks just once.
// IDs refer to MonsterSkillConfig. The verification tool extracts numeric
// parameters and labels only for the skills used by these plans.
export const blast = (id, extra) => ({ id, target: 'blast', ...extra })
export const rest = (id, extra) => ({ id, target: 'prepare', ...extra })
export const cycle = (loop, options) => ({ loop, ...options })
export const all = (id, extra) => ({ id, target: 'all', ...extra })
export const aim = (id, extra) => ({ id, target: 'aim', ...extra })
export const solo = (skill, options) => cycle([[skill]], options)

export const bounce = (id, bounces, extra) => ({ id, bounces, ...extra })
export const sweep = (id, edge, scale) => blast(id, { sweep: edge, adjacent: scale })
export const charge = (id, levels) => rest(id, { charge: true, ...(levels ? { levels } : {}) })
