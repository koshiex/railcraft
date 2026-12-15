// The same ordering is used for finished paths, the beam frontier and
// merged batches. AV 0 is a real result (techniques and opening casts).
export function compareOutcomes(avA, avB, scoreA, scoreB, cyclesA, cyclesB) {
  if (avA == null && avB != null) return 1
  if (avB == null && avA != null) return -1
  if (avA != null && avB != null) {
    if (cyclesA != null || cyclesB != null) {
      const d = (cyclesA ?? cycleIndex(avA)) - (cyclesB ?? cycleIndex(avB))
      if (d) return d
    }
    if (avA !== avB) return avA - avB
  }
  return scoreB - scoreA
}

export function rankingScore(row) {
  const waves = row.reinforcements
  if (!waves) return row.total
  if (!waves.finite) return waves.effective
  // Non-damage losses reduce what is left to clear. Keep the damage ledger
  // and its overkill invariant independent from the progress indicator.
  return (
    waves.removedHP ??
    removedHP(
      waves.effective - (waves.copyDamage ?? 0) - (waves.minionDamage ?? 0),
      waves.entryLoss,
      waves.selfLoss,
      waves.healed,
    )
  )
}
export function removedHP(effective, entryLoss = 0, selfLoss = 0, healed = 0) {
  return effective + entryLoss + selfLoss - healed
}
export function rankOrder(a, b) {
  return (
    compareOutcomes(
      a.reachedAt,
      b.reachedAt,
      rankingScore(a),
      rankingScore(b),
      a.spentCycles,
      b.spentCycles,
    ) || (a.index ?? 0) - (b.index ?? 0)
  )
}

// Count an event exactly on the boundary as part of the preceding cycle.
export function cycleIndex(av) {
  return Math.max(0, Math.ceil((av - 150 - 1e-9) / 100))
}

export function defeatGoal(enemy) {
  return enemy?.defeatAll ? enemy.count + (enemy.nextWave?.foes.length ?? 0) : enemy?.reinforcements?.goal
}

// MoC keeps the number of completed cycles. The second wave starts a
// fresh 150-AV interval. Timestamps stay on the continuous combat clock.
// https://news.17173.com/z/xqtd/content/10072024/160619313.shtml
// https://news.17173.com/z/xqtd/content/09132024/150830071.shtml
// OnPhase1 is a start-of-cycle effect. A killing volley spends the
// cycle even if its timestamp lies on the previous interval's right edge.
// https://news.17173.com/z/xqtd/content/02022024/161758593.shtml
export function transitionAt(av, fired = false) {
  return { at: av, spent: cycleIndex(av) + Number(fired) }
}
export function spentCycles(av, transition, fired = false) {
  if (av == null) return null
  if (!transition || av < transition.at) return cycleIndex(av) + Number(fired)
  return transition.spent + cycleIndex(av - transition.at) + Number(fired)
}
export function cycleEnd(index, transition) {
  return !transition || index < transition.spent
    ? 150 + 100 * index
    : transition.at + 150 + 100 * (index - transition.spent)
}
export function cycleEnds(count, transition) {
  return Array.from({ length: count }, (_, i) => cycleEnd(i, transition))
}

// AV zero is a real event. Keep the first teammate in slot order for simultaneous hits.
export function firstLethal(members) {
  let hit
  for (const { charId, received } of members) {
    const av = received?.firstLethal
    if (av != null && (!hit || av < hit.av)) hit = { charId, av }
  }
  return hit
}
