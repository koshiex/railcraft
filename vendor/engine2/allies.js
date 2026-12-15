// Report an assignment, not a promise to cast. Team-wide effects and
// conditional priorities do not have one guaranteed recipient.
const elation = new Set(['1503', '1511', '8009', '8010'])
const single = new Set([
  '1001',
  '1101',
  '1202',
  '1224',
  '1225',
  '1306',
  '1313',
  '1314',
  '1412',
  '1414',
  '1512',
  '8007',
  '8008',
])
const healers = new Set(['1105', '1110', '1203', '1211', '1217', '1301'])

export function preferredAlly(ctx, m) {
  const selected = m.policy.buffTarget
  if (selected != null) {
    const manual = ctx.members.find((x) => x.charId === String(selected) || x.idx === selected)
    if (manual && manual.idx !== m.idx) return manual.idx
  } else {
    if (m.charId === '1225') {
      const breaker = ctx.members.find((x) => ['1315', '1310', '1317'].includes(x.charId))
      if (breaker) return breaker.idx
    }
    if (m.charId === '8007' || m.charId === '8008') {
      const castorice = ctx.members.find((x) => x.charId === '1407')
      if (castorice) return castorice.idx
    }
    if (elation.has(m.charId)) {
      for (const id of ['1506', '1505', '1513']) {
        const partner = ctx.members.find((x) => x.charId === id && x.idx !== m.idx)
        if (partner) return partner.idx
      }
    }
  }
  return m.allyTarget
}

export function supportPlan(ctx, m) {
  if (ctx.members.length < 2) return
  const auto = m.policy.buffTarget == null
  if (m.charId === '1225' && m.eidolon >= 6) return { kind: 'team' }
  const kind =
    m.charId === '1415'
      ? 'preference'
      : healers.has(m.charId)
        ? 'healing'
        : single.has(m.charId) || elation.has(m.charId)
          ? 'ally'
          : null
  if (!kind) return
  if (kind === 'preference' && auto) return { kind, auto }
  const to = m.allyTarget
  if (to === m.idx || !ctx.members[to]) return
  return { kind, auto, target: ctx.members[to].charId }
}
