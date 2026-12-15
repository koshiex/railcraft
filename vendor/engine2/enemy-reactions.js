// Silvermane Cannoneer, Soldier04_00. A link follows the creature, not
// the array index. A new occupant in a persistent slot needs a fresh link.
import { strikeBeacon } from './beacon.js'
import { plans } from '../../shared/enemy-plans.js'
import { extraState, hitPositions, targetAt } from './targets.js'
import { frozenAt } from './equipment.js'
import { uniform } from './random.js'

function identity(st, p) {
  const en = targetAt(st, p)
  return [st.field?.slots[p] ?? p, en.defeats ?? 0, en.phase ?? 0, en.spawnHP ?? 0].join(':')
}

function candidate(st, ctx, p) {
  const occupied = new Set()
  for (let k = 0; k < ctx.enemyCount; k++) {
    const en = targetAt(st, k)
    if (k !== p && !en.defeat && en.cover) occupied.add(en.cover)
  }
  const eligible = ctx.foes.flatMap((f, q) =>
    q !== p && !targetAt(st, q).defeat && !occupied.has(identity(st, q)) ? [q] : [],
  )
  const preferred = eligible.filter((q) => !plans[ctx.foes[q].cfg.attackId]?.support)
  const choices = preferred.length ? preferred : eligible
  if (choices.length < 2 || !st.rng) return choices[0]
  return choices[Math.floor(uniform(st, 'enemy:cover') * choices.length)]
}
function support(st, ctx, p, first) {
  const en = targetAt(st, p)
  const plan = plans[ctx.foes[p].cfg.attackId]
  if (!plan?.support || ctx.enemyCount === 1 || en.defeat || en.broken) return
  const receiving = identity(st, p)
  for (let q = 0; q < ctx.enemyCount; q++) {
    const ally = targetAt(st, q)
    if (ally.cover === receiving && !ally.defeat) return
    if (!first && en.cover === identity(st, q) && !ally.defeat) return
  }
  const q = candidate(st, ctx, p)
  if (q == null) return
  en.cover = identity(st, q)
  return { ...plan.support, helping: st.field?.slots[q] ?? q }
}
export function linkReinforcements(st, ctx, positions = ctx.foes.keys()) {
  if (!ctx.individualAttacks) return
  for (const p of positions) support(st, ctx, p, true)
}
export function renewSupport(st, ctx, p) {
  const en = targetAt(st, p)
  if (en.attackTurn % 2 === 0) return support(st, ctx, p, false)
}
export function coverAttack(st, ctx, position) {
  if (ctx.enemyCount === 1 || targetAt(st, position).defeat) return
  const key = identity(st, position)
  for (let q = 0; q < ctx.enemyCount; q++) {
    const en = targetAt(st, q)
    if (en.cover !== key || en.defeat || en.broken || frozenAt(st, q) || extraState(st, q).skipControlledTurn)
      continue
    const step = plans[ctx.foes[q].cfg.attackId]?.reaction
    if (step) return { q, step, supporting: st.field?.slots[position] ?? position }
  }
}

// An attack resolving after the stance has been broken cannot trigger a
// retaliation. A counter advances the next *ordinary* turn of this enemy.
export function provoke(st, ctx, event) {
  const actor = ctx.members.findIndex((m) => m.charId === event.charId)
  if (actor < 0) return
  for (const p of hitPositions(event, event.charId)) {
    const en = targetAt(st, p)
    if (!en || en.defeat || en.broken) continue
    if (en.leafStance && !en.attackers && !frozenAt(st, p) && !extraState(st, p).skipControlledTurn) {
      en.leafActor = actor
      en.attackers = 1
      en.pendingRetaliations = 1
    }
    if (en.chain && !en.aimed.includes(actor)) en.aimed = [...en.aimed, actor]
    if (en.levels > 0) {
      const id = ctx.foes[p].cfg.attackId
      if (id === 8033020) {
        if (
          !event.hits.some((h) => h.uncertainTarget) ||
          hitPositions({ hits: event.hits.filter((h) => !h.uncertainTarget) }, event.charId).includes(p)
        )
          strikeBeacon(st, ctx, p, event)
        continue
      }
      if (plans[id]?.retaliate) {
        const mask = 1 << actor
        if ((en.attackers ?? 0) & mask || frozenAt(st, p)) continue
        en.attackers = (en.attackers ?? 0) | mask
        en.pendingRetaliations = (en.pendingRetaliations ?? 0) + 1
      }
      en.levels--
      if (!en.levels && id === 4063010) {
        delete en.charging
        en.attackTurn++
      }
    }
    if (!en.guard || frozenAt(st, p)) continue
    delete en.guard
    en.aim = actor
    en.nextAv = st.av
  }
}
