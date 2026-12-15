// 4.7, Monster_AML_Minion02_01_Ability, RallyHP_Controller_V2 and RallyHP_V2.
// B is the upper edge of the recoverable band, as a ratio of the owner's max
// HP. The band is missing HP, not a second health pool or an incoming DoT.
import { skillInfo } from '../../shared/attacks.js'
import { party, restore } from './health.js'
import { seats, statusOf } from './recipients.js'
import { hitPositions } from './targets.js'

const sources = new Set([
  403201001, 403205001, 403301001, 403301002, 403302001, 403302003, 403302004, 403303001, 406301004,
  406301005,
])
const flameReaver = 403401002
const epsilon = 1e-10

const ceiling = (pool) => Math.min(pool.rallyHP ?? 0, pool.hpLimit ?? 1)

export function corroded(pool) {
  const remaining = ceiling(pool) - (pool.hpRatio ?? 1)
  return remaining > epsilon ? remaining : 0
}

// Monster_W4_Griffin_01 Skill04 adds DamageValue only to the opening
// 55% hit. Assume HitSplitRatio scales this flat value like DamagePercentage.
// Snapshot before shields, Matrix redistribution or this attack's own HP loss.
export function gryphonDamage(api) {
  return corroded(api.custom) * api.stats().hp * skillInfo(403303004).params[1] * 0.55
}

function remove(pool) {
  delete pool.rallyHP
  delete pool.rallyRate
  delete pool.rallyCostOnly
}

// OnBeforeBeingHitAll / OnAfterBeingHitAll run on the defender. Once installed,
// the controller observes later direct HP loss from other attackers as well.
export function corrode(pool, before, after, id, phase = 1) {
  if (after >= before - epsilon) return
  const edge = ceiling(pool)
  const active = edge > before + epsilon
  if (id === flameReaver) {
    // FireProwler_00 Skill02 and its all-target Assist install the same
    // controller with phase-dependent transfer rates and 30% Renewal.
    pool.rallyRate = skillInfo(403401009).params[phase === 2 ? 1 : 0]
  } else if (sources.has(id)) {
    delete pool.rallyRate
  } else if (!active) return
  const transfer = pool.rallyRate ?? 0.5
  pool.rallyHP = (active ? edge : before) - (1 - transfer) * (before - after)
  delete pool.rallyCostOnly
}

// Monster_XP_Elite01_02 Skill05 applies this AFTER its normal attack, before
// LoseHPByRatio. The fresh modifier omits MDF_Strongth_AllDamageTypeAddedRatio.
// A prior ordinary modifier instead survives unchanged across the HP cost.
export function primeCorrosion(pool) {
  if (corroded(pool)) return
  pool.rallyHP = pool.hpRatio ?? 1
  delete pool.rallyRate
  pool.rallyCostOnly = true
}

// Called exclusively for a positive HP gain. Absorption does not grant Renewal.
export function releaseCorrosion(pool) {
  if (pool.rallyHP == null || corroded(pool)) return
  if (!pool.rallyCostOnly && (pool.hpRatio ?? 1) >= pool.rallyHP - epsilon)
    pool.renewal = pool.rallyRate ? skillInfo(403401009).params[2] : 0.5
  remove(pool)
}

function affected(ctx, st, consume) {
  let count = 0
  const line = st.shared.territory == null ? seats(st, ctx) : [st.shared.territory]
  for (const seat of line) {
    const pool = statusOf(st, ctx, seat)
    if (!corroded(pool)) continue
    count++
    if (consume) remove(pool)
  }
  return count
}

export const countCorroded = (ctx, st) => affected(ctx, st, false)
export const absorbCorroded = (ctx, st) => affected(ctx, st, true)

export function recoverCorrosion(api, entry, skill) {
  const hero = api.custom
  if (!hero.rallyHP && !hero.renewal && !hero.sprite?.rallyHP && !hero.sprite?.renewal) return
  const memo =
    skill.slot === 'memo' || entry.hits.some((h) => h.charId === api.member.charId && h.memo && !h.additional)
  const pool = memo ? hero.sprite : hero
  if (!pool?.rallyHP && !pool?.renewal) return
  const hits = entry.hits.filter((h) => !h.additional && !!h.memo === memo)
  const bonus = hits.find((h) => h.charId === api.member.charId && h.renewal)?.renewal
  // HealMark counts unique recipients, including those defeated by this action.
  // For an averaged bounce without sampled recipients use the guaranteed minimum.
  const positions = hitPositions({ hits: hits.filter((h) => !h.uncertainTarget) }, api.member.charId)
  const targets = positions.length || (hitPositions({ hits }, api.member.charId).length ? 1 : 0)
  if (!targets) return
  if (bonus) delete pool.renewal
  const before = corroded(pool)
  if (!before && !bonus) return
  let restored = 0
  if (before) {
    const t = party(api).find((t) => t.pool === pool)
    if (t && pool.hpRatio > 0) {
      const initial = pool.hpRatio
      restore({ ...api, entry }, t, before * t.max * Math.min(1, targets * 0.2), false, 0, true)
      restored = (pool.hpRatio - initial) * t.max
    }
  }
  entry.corrosion = {
    before,
    after: corroded(pool),
    targets,
    restored,
    renewal: !!bonus,
    ...(bonus ? { bonus } : {}),
    ...(memo ? { memo: true } : {}),
  }
}
