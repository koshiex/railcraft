// Monster_W4_Claymore_00, Griffin_01 and Strongman_00, MoC 1037.
// The owner is a stable report slot. Its combat position can change when
// the other elite dies, another creature is summoned or the wave switches.
import { skillInfo } from '../../shared/attacks.js'
import { loseEnemyHP } from './enemy-health.js'
import { frozenAt } from './equipment.js'
import { uniform } from './random.js'
import { seats } from './recipients.js'
import { extraState, targetAt } from './targets.js'

const archer = 403205002
const warrior = 4012010

// Keep the focus at zero. The two positions closest to a centred Praetor
// are 1 and 2. At an outside edge only the free flank can be kept adjacent.
export function escortSpawn(st, ctx, p, step, empty) {
  const { length } = st.field.slots
  const open = 5 - length
  // These summons use normalized action delays, not percentages of
  // the summoner's own turn. Fill vacant positions in spawn order.
  if (['foam', 'eagles', 'hounds', 'beacons', 'soldiers'].includes(step.summon)) {
    const { params } = skillInfo(step.id)
    const slots =
      step.summon === 'eagles'
        ? params.slice(1)
        : ['hounds', 'beacons'].includes(step.summon)
          ? params
          : step.summon === 'foam'
            ? [params[0], params[0]]
            : [1, 1]
    const adjacent = step.summon === 'foam' || step.summon === 'hounds'
    return empty.slice(0, Math.min(slots.length, open)).map((slot, i) => ({
      slot,
      position: adjacent ? Math.min(length + i, p + i + 1) : length + i,
      delay: slots[i],
    }))
  }
  const count = Math.min(2, empty.length, 5 - length)
  if (!count) return []
  // Griffin_01.Skill02 loops twice (1463–1529), up to the formation cap.
  if (step.summon === 'archers') {
    const edge = p % 2 ? 3 : 4
    return empty.slice(0, count).map((slot, i) => ({ slot, position: Math.min(length, edge) + i, delay: 1 }))
  }
  if (count === 1) {
    const position = p === 1 ? 3 : p === 2 ? 4 : 2
    return [{ slot: empty[0], position: Math.min(length, position), delay: 1 }]
  }
  return empty.slice(0, 2).map((slot, i) => ({ slot, position: p + i + 1, delay: 1 }))
}

// Skill04 selects up to two of the caster's warriors. Attacks that kill
// them before this step reduce the multiplier. Absorption is not a kill.
function sacrifice(st, ctx, p) {
  const owner = st.field?.slots[p]
  if (owner == null) return 0
  const living = ctx.foes.flatMap(({ cfg }, q) =>
    cfg.escortOf === owner && cfg.attackId === warrior && !targetAt(st, q).defeat ? [q] : [],
  )
  const selected = Math.min(living.length, 2)
  for (let i = 0; i < selected; i++) {
    const index =
      st.rng && living.length > selected - i ? Math.floor(uniform(st, 'enemy:absorb') * living.length) : 0
    const [q] = living.splice(index, 1)
    targetAt(st, q).absorbed = true
  }
  return selected
}

export function escortStep(st, ctx, p, step) {
  const id = typeof step === 'number' ? step : step.id
  if (id === 803302002 && ctx.enemyCount >= 5) return { id: 803302001, target: 'blast' }
  if (id === 403303002 && ctx.enemyCount >= 5) return { id: 403303001, target: 'all' }
  if (id === 401301004) {
    const [base, penalty, bonus, turns] = skillInfo(id).params
    const count = sacrifice(st, ctx, p)
    const targets = st.shared.territory == null ? seats(st, ctx).length : 1
    return {
      ...step,
      id,
      target: 'all',
      split: true,
      scale: base + bonus * count,
      effect: { kind: 'vulnerable', turns, amount: penalty / targets, fixed: true },
    }
  }
  if (id === 401201001 && ctx.foes[p].cfg.attackId === warrior && targetAt(st, p).armor > 0) {
    const [, chance, turns, shakeDelay] = skillInfo(id).params
    return { ...step, id, effect: { kind: 'reverberation', chance, turns, shakeDelay } }
  }
  return step
}

export function escortLeaving(st, ctx) {
  return ctx.foes.flatMap((_, p) => {
    const enemy = targetAt(st, p)
    return enemy.absorbed && !enemy.defeat ? [p] : []
  })
}

// ShadowControl.OnBeforeDying. Pay the owner once per defeated archer.
// The killing action against the archer gets its normal kill rewards.
export function escortLoss(st, ctx) {
  for (const p of st.shared.defeated ?? []) {
    const { attackId, escortOf } = ctx.foes[p].cfg
    if (attackId !== archer || escortOf == null) continue
    const owner = st.field.slots.indexOf(escortOf)
    if (owner < 0 || targetAt(st, owner).defeat) continue
    const amount = loseEnemyHP(st, ctx, owner, skillInfo(403303002).params[2], 'archer')
    if (amount) targetAt(st, p).defeat.archerLoss = { owner: escortOf, amount }
  }
}

const imprisoned = (b) => b.key === 'welt:prison' || b.key === 'break:prison'

// Skill01_Abort dispels control and exits Break instead of firing. There
// is no natural Archer turn on which it could get its Toughness back.
function abort(st, ctx, p) {
  const enemy = targetAt(st, p)
  const extra = extraState(st, p)
  delete extra.breakControl
  delete extra.skipFrozenTurn
  delete extra.skipControlledTurn
  delete enemy.hypeEnjoy
  for (const hero of Object.values(st.custom)) {
    if (Array.isArray(hero.frozen) && hero.frozen[p]) hero.frozen[p] = 0
  }
  enemy.debuffs = enemy.debuffs.filter((b) => !b.untilRecovery && !imprisoned(b))
  if (!enemy.broken) return
  enemy.broken = false
  enemy.toughness = ctx.foes[p].total
  extra.exo = 0
  for (const trigger of enemy.triggers ?? []) trigger.used = false
}

// ShadowControl.OnListenAfterAttack (3245–3311) matches the attacker to
// the summoner. CN and EN agree, the Russian localization reverses it.
// Skill01_Insert (2606) explicitly supplies 10 energy. It is injected
// by OwnerEntityAddAbility, not an additional cast of native Skill01.
export function* queueArchers(st, ctx, p) {
  if (!st.field) return
  const owner = targetAt(st, p)
  for (let q = 0; q < ctx.enemyCount; q++) {
    if (owner.defeat) return
    const { cfg } = ctx.foes[q]
    if (cfg.attackId !== archer || cfg.escortOf !== st.field.slots[p]) continue
    const enemy = targetAt(st, q)
    if (enemy.defeat) continue
    if (
      enemy.broken ||
      enemy.hypeEnjoy ||
      frozenAt(st, q) ||
      extraState(st, q).skipControlledTurn ||
      enemy.debuffs.some(imprisoned)
    )
      abort(st, ctx, q)
    else yield q
  }
}
