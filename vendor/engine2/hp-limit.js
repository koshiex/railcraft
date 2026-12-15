// MCommon_BlackBlood occupies the top of the HP bar. It prevents
// recovery without changing Max HP, dealing damage or triggering a heal.
// Two types of restrictions must expire independently. If a custom stage
// combines them we use the stricter cap, without stacking the percentages.
export function updateLimit(pool) {
  const limit = Math.min(pool.fixedLimit ?? 1, 1 - (pool.threats?.prana?.amount ?? 0))
  if (limit >= 1) delete pool.hpLimit
  else {
    pool.hpLimit = limit
    pool.hpRatio = Math.min(pool.hpRatio ?? 1, limit)
  }
}

export function fixedLimit(pool, limit) {
  if (limit == null) delete pool.fixedLimit
  else pool.fixedLimit = limit
  updateLimit(pool)
}

export function expirePrana(pool) {
  const mark = pool?.threats?.prana
  if (mark && !--mark.left) {
    delete pool.threats.prana
    updateLimit(pool)
  }
}
