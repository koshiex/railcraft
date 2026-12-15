// Enemy statuses live on the victim. The attacker's raw ATK is snapshotted
// at application. A target can carry the DOT into another wave.
import { updateLimit } from './hp-limit.js'
import { glory } from './nikador.js'
import { effectHitRate, skillInfo } from '../../shared/attacks.js'
import { attackerMultiplier } from './incoming.js'
import { effectChance, roll } from './random.js'
import { delay } from './targets.js'

const skipped = ['fear', 'freeze', 'stun', 'sleep', 'strong']
const controls = ['domination', ...skipped, 'outrage', 'entangle']
export const lostTurn = (custom) => skipped.find((k) => custom?.threats?.[k])
// MCommon_Confine (GlobalModifier_Common_Specific) disables reactions
// and Ultra until the owner's next turn, but does not consume that turn.
// Gatekeeper and the Titan supply a delay and no separate SPD reduction.
const confined = (b) => b.key === 'incoming:imprisonment'
export const incapacitated = (custom, unit) =>
  !!custom?.abducted ||
  !!custom?.threats?.entangle ||
  !!custom?.threats?.outrage ||
  !!custom?.threats?.domination ||
  !!lostTurn(custom) ||
  !!unit?.buffs?.some(confined)
export function releaseImprisonment(unit) {
  if (!unit.buffs?.some(confined)) return false
  unit.buffs = unit.buffs.filter((b) => !confined(b))
  return true
}

const alterations = {
  defDown: ['defPct', 'Снижение защиты'],
  slow: ['spdPct', 'Замедление'],
  fatigue: ['dmgBonus', 'Снижение урона'],
  weaken: ['atkPct', 'Снижение силы атаки'],
  vulnerable: ['dmgReduction', 'Уязвимость'],
  imprisonment: ['spdPct', 'Заключение'],
}

function details(hit) {
  if (typeof hit.effect !== 'string') return hit.effect
  const p = skillInfo(hit.id).params
  switch (hit.effect) {
    case 'delay':
      return { kind: 'delay', delay: p[1] }
    case 'defDown':
      return { kind: 'defDown', amount: p[1], turns: p[2] }
    case 'bleed':
      return { kind: 'bleed', chance: p[1], hp: p[2], scale: 5, turns: p[3] }
    case 'wind':
      return { kind: 'wind', chance: p[4], stacks: p[1], turns: p[2], scale: p[3] }
    default:
      throw new Error('Неизвестный эффект ' + hit.effect)
  }
}

// A Matrix charge protects the entire party for one enemy action.
// Aventurine protects himself while Fortified Wager is active.
function blockControl(api, hit) {
  const { state, custom, member, unit } = api
  if (member.charId === '1404' && custom.vendetta) return member.charId
  if (glory(unit) >= 2) return 'glory'
  if (
    state.shared.territory != null ||
    custom.conc ||
    custom.parry ||
    custom.fever ||
    (member.charId === '1506' && custom.stance) ||
    (member.charId === '1413' && (custom.riddle || custom.memoria >= 16)) ||
    custom.kind === 'evey' ||
    api.master?.custom.fever ||
    api.master?.custom.stance
  )
    return member.charId
  const fu = state.custom['1208']
  if (hit.matrix || (fu?.matrixGuard && api.getBuff('fu:hp'))) {
    fu.matrixGuard = false
    hit.matrix = true
    return '1208'
  }
  if (member.charId === '1304' && api.getBuff('avent:wager') && (custom.guardTurn ?? 0) <= unit.turns) {
    custom.guardTurn = unit.turns + 2
    return '1304'
  }
}

// AvatarSkillTreeConfig, A4 (A6 for Luocha). These are specific
// debuff RES multipliers, independent of the character sheet's Effect RES.
const controlResistance = {
  1013: 0.35,
  1107: 0.35,
  1109: 0.35,
  1110: 0.35,
  1203: 0.7,
  1213: 0.35,
  1217: 0.35,
}
const damageOverTime = new Set(['wind', 'shock', 'bleed', 'burn', 'samBurn', 'windShear'])
export function incomingChance(api, hit, kind, base, ehr, fixed = false) {
  const { member, custom, unit } = api
  if (custom.kind === 'ica') return { chance: 0, blocked: member.charId }
  if (kind === 'delay') return { chance: 1 }
  const control = controls.includes(kind) || kind === 'imprisonment'
  const specific = control
    ? (controlResistance[member.charId] ?? 0)
    : member.charId === '1008' && damageOverTime.has(kind)
      ? 0.5
      : 0
  const chance = fixed ? 1 : effectChance(base, ehr, api.stats().effectRes, specific)
  if (!chance) return { chance }
  const blocked = control && blockControl(api, hit)
  if (blocked) return { chance: 0, blocked }
  if (member.charId === '1207' && (custom.debuffGuardTurn ?? 0) <= unit.turns) {
    custom.debuffGuardTurn = unit.turns + 2
    return { chance: 0, blocked: '1207' }
  }
  if (api.getBuff('lynx:e2guard')) {
    api.removeBuff('lynx:e2guard')
    return { chance: 0, blocked: '1110' }
  }
  return { chance }
}

function apply(api, hit, rule) {
  const { kind, turns = 1, amount } = rule
  const { state, member, unit, custom } = api
  const { level, cfg } = api.ctx.foes[hit.position ?? 0]
  const { chance, blocked } = incomingChance(
    api,
    hit,
    kind,
    rule.chance ?? 1,
    effectHitRate(level, cfg.attackGroup),
    rule.fixed,
  )
  const attempts = rule.attempts ?? 1
  let landed = 0
  for (let i = 0; i < attempts; i++)
    if (state.rng ? roll(state, 'incoming:effect:' + kind + ':' + member.charId, chance) : chance > 0)
      landed++
  const success = landed > 0
  const receipt = {
    kind,
    chance,
    success,
    ...(attempts > 1 && { attempts, landed }),
    ...(blocked && { blocked }),
  }
  if (!success) return receipt
  if (rule.delay) {
    delay(unit, rule.delay)
    receipt.delay = (rule.delay * 10000) / unit.spdCur
  }
  if (kind === 'delay') return receipt
  receipt.turns = turns
  markApplied(api, alterations[kind] ? (rule.key ?? 'incoming:' + kind) : kind)
  if (alterations[kind]) {
    const [stat, label] = alterations[kind]
    const key = rule.key ?? 'incoming:' + kind
    receipt.amount = amount
    api.addBuff({ stat, key, label, value: -amount, duration: turns })
    return receipt
  }
  const threats = (custom.threats ??= {})
  if (kind === 'fearPre') {
    threats.fearPre = { left: turns, slot: state.field?.slots[hit.position] ?? hit.position }
    return receipt
  }
  if (kind === 'prana') {
    const before = custom.hpRatio ?? 1
    threats.prana = { left: turns, amount }
    updateLimit(custom)
    return { ...receipt, amount, clipped: (before - custom.hpRatio) * api.stats().hp }
  }
  if (kind === 'sleep') {
    threats[kind] = { left: turns, heal: rule.heal ?? 0.35, amount: rule.amount ?? 0.5 }
    return receipt
  }
  const stacks =
    kind === 'entangle'
      ? 1
      : rule.stacks
        ? Math.min(rule.max ?? 5, (threats[kind]?.stacks ?? 0) + rule.stacks * landed)
        : 0
  const raw =
    rule.scale == null && rule.hp
      ? Infinity
      : (rule.scale ?? 0) * hit.strength * attackerMultiplier(api, hit.position)
  threats[kind] = {
    level,
    left: turns,
    ...(threats[kind]?.aimedBy ? { aimedBy: threats[kind].aimedBy } : {}),
    ...(rule.shakeDelay != null ? { shakeDelay: rule.shakeDelay } : {}),
    raw: rule.hp ? Math.min(raw, rule.hp * api.stats().hp) : raw,
    ...(stacks && { stacks }),
  }
  if (stacks) receipt.stacks = stacks
  return receipt
}

export function inflict(api, hit, main, contacts = 1) {
  if (hit.effect?.kind === 'fearPre' && api.custom.threats?.fear) return []
  const effect = details(hit)
  const entries = Array.isArray(effect) ? effect : [effect]
  return entries
    .filter((rule) => (main ? !rule.adjacentOnly : !rule.primaryOnly))
    .map((rule) => apply(api, hit, rule.perContact && contacts > 1 ? { ...rule, attempts: contacts } : rule))
}
// Some follow-ups are stored at full charge. A second disability still
// blocks them, and removing an unrelated debuff must not trigger a cast.
export function controlReleased(api) {
  if (api.master || incapacitated(api.custom, api.unit) || api.cleared?.()) return
  api.member.hooks?.onControlReleased?.(api)
}
export function freeControl(api) {
  const before = incapacitated(api.custom, api.unit)
  if (api.custom.threats) {
    for (const kind of controls) delete api.custom.threats[kind]
  }
  if (api.getBuff('incoming:imprisonment')) api.removeBuff('incoming:imprisonment')
  if (before) controlReleased(api)
}

// Keep the last application of each status. An expired entry has no
// effect, and reapplication (including a new stack) makes it newest.
export function markApplied(api, key) {
  const c = api.custom
  c.debuffOrder = (c.debuffOrder ?? []).filter((k) => k !== key)
  c.debuffOrder.push(key)
}
export function cleanse(api, lastAdded = false) {
  const removed = removeStatus(api, lastAdded)
  if (removed === 'prana') updateLimit(api.custom)
  if (controls.includes(removed) || removed === 'imprisonment') controlReleased(api)
  return removed
}
function removeStatus(api, lastAdded) {
  const threats = api.custom.threats
  if (lastAdded) {
    const order = api.custom.debuffOrder
    while (order?.length) {
      const k = order.pop()
      if (k.startsWith('incoming:')) {
        if (!api.getBuff(k)) continue
        api.removeBuff(k)
        return k.slice('incoming:'.length).split('@')[0]
      }
      const pool = k === 'samBurn' || k === 'windShear' ? api.custom : threats
      if (pool?.[k]) {
        delete pool[k]
        return k
      }
    }
  }
  // Prefer control, then other removable negative statuses.
  if (threats) {
    const key = [...controls, ...Object.keys(threats)].find((k) => threats[k])
    if (key) {
      delete threats[key]
      return key
    }
  }
  const status = api.unit.buffs.find((b) => b.key?.startsWith('incoming:'))
  if (status) {
    api.removeBuff(status.key)
    return status.key.slice('incoming:'.length).split('@')[0]
  }
  for (const key of ['samBurn', 'windShear'])
    if (api.custom[key]) {
      delete api.custom[key]
      return key
    }
}
