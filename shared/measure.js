// Use the public, unrounded event stream, independent of the benchmark's
// internal setup. A missing action is not the same thing as zero damage.
/** @param {{charId:string,action:string,type?:string,count?:boolean,recovery?:boolean,incoming?:'raw'|'mitigated'|'taken'|'energy'}} target */
export function measure(report, target) {
  const { charId, action, type, count, incoming } = target
  const events = []
  for (const [index, e] of report.timeline.entries()) {
    if (e.action !== action) continue
    if (target.recovery) {
      const heal = e.heals?.find((h) => h.source === charId && h.target === charId && !h.memo)
      if (!heal) continue
      return { events: [{ index, av: e.av }], value: heal.healing }
    }
    if (incoming) {
      const packet = e.incoming?.find((t) => t.charId === charId && !t.indirect)
      if (incoming === 'energy') {
        if (!packet) continue
        const value = packet.energyAfterReactions - packet.energyBefore
        return Number.isFinite(value) ? { events: [{ index, av: e.av }], value } : null
      }
      const d = packet?.damage
      if (!d) continue
      return {
        events: [{ index, av: e.av }],
        value: incoming === 'mitigated' ? d.raw * d.mitigation : d[incoming],
      }
    }
    if (e.charId !== charId) continue
    const hits = type ? e.hits.filter((h) => h.charId === charId && h.type === type) : e.hits
    if (type && !hits.length) continue
    events.push({ index, av: e.av })
    if (!count) return { events, value: type ? hits.reduce((n, h) => n + h.damage, 0) : e.damage }
  }
  return count && events.length ? { events, value: events.length } : null
}

// A row can use multiple actions or the same action more than once.
// Refuse to compare if the sequence changed, even when its total is close.
/** @param {import('../web/domain').Report} report
 * @param {import('../web/domain').RotationExample} item */
export function checkRotation(report, item) {
  const events = report.timeline.filter((e) => e.charId === item.charId)
  if (events.length !== item.sequence.length || events.some((e, i) => e.action !== item.sequence[i]))
    return null
  const rows = item.checks.map((check) => {
    const source = check.at.map((i) => events[i])
    const actual = source.reduce((sum, e) => {
      if (!check.type) return sum + (e?.[item.metric] ?? NaN)
      const hits = e?.hits.filter((h) => h.charId === item.charId && h.type === check.type)
      if (!hits?.length) return NaN
      return sum + hits.reduce((n, h) => n + h.damage, 0)
    }, 0)
    const delta = actual - check.expected
    return { ...check, actual, delta, events: source, ok: Math.abs(delta) <= check.tolerance + 1e-9 }
  })
  return { events, rows, ok: rows.every((r) => r.ok) }
}
