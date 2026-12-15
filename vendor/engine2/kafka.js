// Monster_W2_Kafka_00_Ability, MCommon_MindControl and
// OnListenCharmMakeDamage in GlobalModifier_Common_Specific (957e082).
// 2004010 uses the one-phase rotation. The delayed Revelation mechanic
// belongs to different templates.
import { skillInfo, attackStrength } from '../../shared/attacks.js'
import { controlReleased, inflict } from './enemy-effects.js'
import { frozenAt } from './equipment.js'
import { uniform } from './random.js'
import { idOf, identityOf, recipient, seats, statusOf } from './recipients.js'
import { extraState, targetAt } from './targets.js'

const slot = (st, p) => st.field?.slots[p] ?? p
function pick(st, line, key, n) {
  return line[st.rng ? Math.floor(uniform(st, key) * line.length) : n % line.length]
}

export function dominate(api, entry) {
  const { state: st, ctx } = api
  const { position: p, enemyMove: info } = entry
  const en = targetAt(st, p)
  const [turns, , , , chance] = skillInfo(info.id).params
  const line = st.shared.territory == null ? seats(st, ctx) : [st.shared.territory]
  const seat = pick(st, line, 'enemy:domination', line.length - 1 + (en.whispers ?? 0))
  en.whispers = (en.whispers ?? 0) + 1
  const target = recipient(api, seat)
  const effects = inflict(
    target,
    { position: p, strength: info.strength, effect: { kind: 'domination', turns, chance } },
    true,
  )
  if (effects[0].success) target.custom.threats.domination.source = slot(st, p)
  // ModifyActionDelay is a sibling of AddModifier, outside its success branch.
  const unit = target.unit
  if (Number.isFinite(unit.nextAv)) {
    const before = unit.nextAv
    unit.nextAv = Math.max(st.av, unit.nextAv - 10000 / unit.spdCur)
    effects[0].advanced = before - unit.nextAv
  }
  info.afflicted = [{ ...identityOf(target), effects }]
}

export function dispelDomination(api, p) {
  const { state: st, ctx } = api
  for (const s of seats(st, ctx)) {
    const pool = statusOf(st, ctx, s)?.threats
    if (pool?.domination?.source !== slot(st, p)) continue
    delete pool.domination
    controlReleased(recipient(api, s))
  }
}

// Consume this turn in place of Basic/Skill. The hidden Pursued damage
// task specifies no SPHitRatio and is not an ordinary Basic ATK.
export function forcedStrike(api) {
  const { state: st, ctx } = api
  const seat = api.seat ?? api.index
  const source = api.custom.threats.domination
  const p = st.field ? st.field.slots.indexOf(source.source) : source.source
  const foe = ctx.foes[p]?.cfg
  if (foe?.attackId !== 2004010) {
    delete api.custom.threats.domination
    controlReleased(api)
    return
  }
  const line = seats(st, ctx)
  const candidates = st.shared.territory == null ? line.filter((i) => i !== seat) : []
  const target = pick(st, candidates, 'enemy:charmed', source.left - 1)
  const id = 200401004
  const [, power, hi, lo] = skillInfo(id).params
  const teamAtk = line.reduce((sum, i) => sum + recipient(api, i).stats().atk, 0)
  const ratio = teamAtk > 0 ? (api.stats().atk * line.length) / teamAtk : 1
  const scale = power * Math.min(hi, Math.max(lo, ratio))
  const strength = attackStrength(foe)
  const hit = {
    id,
    target: 'aggro',
    position: p,
    energy: 0,
    strength,
    scale,
    selected: [target],
    friendly: true,
  }
  const info = {
    id,
    attackId: foe.attackId,
    target: 'aggro',
    energy: 0,
    strength,
    charmed: idOf(ctx, seat),
    ...(target == null ? { missed: true } : { scale, aim: idOf(ctx, target) }),
  }
  return { p, info, hit: target == null ? undefined : hit }
}

export function afterDominatedTurn(api) {
  const pool = api.custom.threats
  if (pool?.domination && !--pool.domination.left) {
    delete pool.domination
    controlReleased(api)
  }
}

export function pursuit(st, ctx, hit, focus) {
  if (hit.target === 'all' || !statusOf(st, ctx, focus)?.threats?.shock) return
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (ctx.foes[p].cfg.attackId !== 2004010 || (!hit.friendly && hit.position === p)) continue
    const en = targetAt(st, p)
    if (en.pursued || en.broken || en.defeat || frozenAt(st, p) || extraState(st, p).skipControlledTurn)
      continue
    en.pursued = true
    en.pursuitTarget = focus
    en.pendingRetaliations = 1
  }
}

export function pursuitReady(st, ctx, p, en) {
  const focus = en.pursuitTarget
  delete en.pursuitTarget
  return seats(st, ctx).includes(focus) && !frozenAt(st, p) && !extraState(st, p).skipControlledTurn
    ? focus
    : undefined
}
