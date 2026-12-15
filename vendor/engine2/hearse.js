// The unselectable carrier 4014020 follows the body. Model the normal
// decision order using completed turns of the body, never a second HP bar.
// AIFlag and TurnCount are checked by tools/check-hearse-effects.mjs.
import { fixedLimit } from './hp-limit.js'
import { eliminate, summonCopies } from './elimination.js'
import { scriptedLegion } from './nikador.js'

export function carrierTurn(st, ctx) {
  const en = st.enemy
  if (st.field.slots[0] !== ctx.legion.body) return
  const scripted = !ctx.enemyCfg.incoming && scriptedLegion(ctx)
  const turn = en.carrierTurn ?? 0
  const second = en.phase === 2
  if (!scripted && turn) return
  en.carrierTurn = scripted ? (turn + 1) % (second ? 3 : 2) : 1
  if (turn === 1) return
  const absorb = turn === 2
  const leaving = st.field.slots.slice(1)
  if (leaving.length)
    eliminate(
      st,
      ctx,
      en.sides.map((e) => e.position),
      absorb,
    )
  if (absorb) {
    // Skill04 restores the broken body, then Skill03 reads surviving
    // copies. The owner's HP restriction and Fear last through the hit.
    delete st.shared.skipControlledTurn
    delete st.shared.skipFrozenTurn
    delete st.shared.breakControl
    for (const u of Object.values(st.custom)) {
      if (Array.isArray(u.frozen)) u.frozen[0] = 0
      if (u.freeze) u.freeze = false
    }
    en.debuffs = en.debuffs.filter(
      (b) => b.key !== 'break:prison' && b.key !== 'welt:prison' && !(en.broken && b.untilRecovery),
    )
    if (en.broken) {
      en.broken = false
      en.toughness = ctx.foes[0].total
      if (st.shared.exoMax) st.shared.exo = 0
      for (const t of en.triggers) t.used = false
    }
    const n = leaving.length
    return { hearse: { absorbed: leaving, ratio: (30 + 15 * n + (n === 4 ? 30 : 0)) / 100 } }
  }
  const summon = summonCopies(st, ctx)
  const fear = scripted && second
  if (fear) for (const { owner } of summon) st.custom[owner].hearseSign = true
  return { summon, ...(fear && { fear }), ...(leaving.length && { replaced: leaving }) }
}

export function releaseOwners(st, ctx) {
  for (const { charId } of ctx.members) {
    fixedLimit(st.custom[charId])
    delete st.custom[charId].hearseSign
  }
}
