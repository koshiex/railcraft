// Argenti (3024010), phase I. ConfigAbility/Monster/Monster_W2_Argenti_00
// Skill03 / Skill04 and ArgentiTotem_00 (Spear), _01 (Honored), _02 (Shield).
// https://honkai-star-rail.fandom.com/wiki/Argenti_(Boss)
import { skillInfo } from '../../shared/attacks.js'
import { blast, rest } from '../../shared/moves.js'
import { uniform } from './random.js'
import { targetAt, delay, openExo } from './targets.js'
import { seats, idOf, statusOf } from './recipients.js'
import { normalHit } from './formula.js'
import { deductEnemyHP } from './enemy-health.js'

const honored = 3021020
const spear = 3021030
const shield = 3021040
const active = (st, ctx) => ctx.summons?.kind === 'statues' && st.field?.slots[0] === ctx.summons.body

// RandomUnique applies to the three *branches* of Skill03. Drawing the
// branch of a living Spear or Shield still creates another Honored.
function draws(st) {
  if (!st.rng) return [spear, shield] // Most likely pair for deterministic comparisons.
  const choices = [
    [honored, 3],
    [spear, 4],
    [shield, 4],
  ]
  function draw() {
    let value = uniform(st, 'statues:draw') * choices.reduce((sum, [, w]) => sum + w, 0)
    const index = choices.findIndex(([, w]) => (value -= w) < 0)
    return choices.splice(index, 1)[0][0]
  }
  return [draw(), draw()]
}

export function statueGroup(st, ctx, empty) {
  if (!active(st, ctx)) return []
  const available = empty.slice()
  const delays = skillInfo(302401003).params
  const group = []
  for (const id of draws(st)) {
    if (group.length + st.field.slots.length >= 5) break
    let index = available.findIndex((t) => t.id === id)
    if (index < 0) index = available.findIndex((t) => t.id === honored)
    if (index < 0) continue
    const member = available.splice(index, 1)[0]
    const delay = delays[member.id === spear ? 0 : member.id === shield ? 1 : 2]
    group.push({ ...member, delay })
  }
  return group
}

export function statuePlan(st, ctx, position, plan) {
  if (!active(st, ctx)) return plan
  const [first, ...restOfTurn] = plan
  if (position) {
    if (first.id !== 302103001 || !targetAt(st, position).statuePower) return plan
    return [{ ...first, scale: skillInfo(first.id).params[1], hits: 2 }]
  }
  if (first.summon === 'statues' && ctx.enemyCount >= 5)
    return [rest(302401004, { buff: 'statue' }), ...restOfTurn]
  if (first.id === 302401004 && ctx.enemyCount === 1)
    return [restOfTurn[0].id === 302401005 ? blast(302401002) : 302401001, ...restOfTurn]
  return plan
}

function empower(st, ctx, info) {
  const alive = st.enemy.sides.filter((en) => !en.defeat)
  if (!alive.length) return
  const fresh = alive.filter((en) => !en.statuePower)
  const candidates = fresh.length ? fresh : alive
  const index = st.rng ? Math.floor(uniform(st, 'statues:power') * candidates.length) : 0
  const selected = candidates[index]
  selected.statuePower = skillInfo(302401004).params[0]
  info.helping = st.field.slots[selected.position]
}

export function statueAction(st, ctx, position, action, info) {
  if (!active(st, ctx)) return
  if (action.id === 302401004) return empower(st, ctx, info)
  if (!position) return
  const power = !!targetAt(st, position).statuePower
  if (power) info.power = true
  const boss = st.enemy
  if (action.id === 302102001) {
    const [bonus, one, two, turns] = skillInfo(action.id).params
    boss.statueBonus = (boss.statueBonus ?? 0) + bonus * (power ? two : one)
    boss.statueTurns = turns
    info.helping = st.field.slots[0]
    info.statueBonus = boss.statueBonus
  }
  if (action.id === 302104001) {
    const recipients = power ? [boss, ...boss.sides] : [boss]
    for (const en of recipients) en.statueBarrier = true
    info.barriers = recipients.map((en) => st.field.slots[en.position ?? 0])
  }
}

export function tickStatue(en) {
  if (en.statuePower && !--en.statuePower) delete en.statuePower
  if (en.statueTurns && !--en.statueTurns) {
    delete en.statueTurns
    delete en.statueBonus
  }
}

// MMonster_W2_Beast02_00_BlockDamage, Count 1. It suppresses toughness
// reduction and direct damage until OnAfterBeingAttacked. OnAfterBeingHit
// only plays an effect. Callers bypass this check for DoT.
const barriers = new WeakMap()
export function blockWithStatue(pool, entry, slot) {
  const blocked = barriers.get(entry)
  if (blocked?.has(slot)) return true
  if (!pool?.statueBarrier) return false
  delete pool.statueBarrier
  if (entry) {
    if (blocked) blocked.add(slot)
    else barriers.set(entry, new Set([slot]))
  }
  return true
}

function spearBurst(st, ctx, enemyBag, defeat, power) {
  const source = ctx.foes[defeat.position].cfg
  const params = skillInfo(302103002).params
  const E = ctx.enemyCfg
  const burst = []
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.defeat) continue
    const position = st.field.slots[p]
    if (blockWithStatue(en, defeat, position)) {
      burst.push({ position, kind: 'spear', damage: 0, paid: 0, bar: 0, blocked: true })
      continue
    }
    const { cfg, level, weak } = ctx.foes[p]
    const bag = enemyBag(st, p)
    // As for Dragonfish, an environmental attack scales from its own HP
    // and uses the recipient's DEF and RES. No hero gets hit/kill credit.
    const damage = normalHit({
      scalingValue: source.maxHp,
      multiplier: params[power ? 2 : 0],
      attackerLevel: source.level,
      targetLevel: level,
      res: cfg.res.Physical ?? 0.2,
      resShred: (bag.resShred ?? 0) + (bag.resShred_Physical ?? 0) + (E.extraResShred ?? 0),
      defShred: (bag.defShred ?? 0) + (E.extraDefShred ?? 0),
      vulnerability: [bag.vuln, bag.vuln_Physical, E.extraVuln],
    }).damage
    const paid = deductEnemyHP(st, ctx, p, damage, 'spear')
    const bar =
      !en.broken && E.allowBreak !== false && (weak.Physical || bag.weak_Physical)
        ? Math.min(en.toughness, params[power ? 3 : 1])
        : 0
    if (bar) {
      en.toughness -= bar
      if (!en.toughness && !en.defeat) {
        en.broken = true
        en.breaks++
        openExo(st, ctx, p)
        delay(en, 0.25)
      }
    }
    burst.push({ position, kind: 'spear', damage, paid: Math.round(paid * 10) / 10, bar: bar / 3 })
  }
  defeat.burst = burst
}

export function shatterStatues(st, ctx, enemyBag, hookApi) {
  if (!active(st, ctx)) return
  for (const p of st.shared.defeated) {
    if (!p || st.enemy.defeat) continue
    const id = ctx.foes[p].cfg.attackId
    const en = targetAt(st, p)
    const { defeat } = en
    const power = !!en.statuePower
    if (id === spear) {
      spearBurst(st, ctx, enemyBag, defeat, power)
      continue
    }
    const i = defeat.actor
    const owner = ctx.members[i]
    if (id === honored && owner) {
      const { params, name } = skillInfo(302102002)
      const [bonus, one, two, duration] = params
      const api = hookApi(st, ctx, i)
      const key = 'statues:honored'
      const value = (api.getBuff(key)?.value ?? 0) + bonus * (power ? two : one)
      api.addBuff({ key, label: name, stat: 'dmgBonus', value, duration })
      defeat.statue = { kind: 'honor', targets: [owner.charId], bonus: value, power }
    }
    if (id === shield && (power || owner)) {
      const recipients = power ? seats(st, ctx) : [i]
      for (const seat of recipients) statusOf(st, ctx, seat).statueBarrier = true
      defeat.statue = { kind: 'barrier', targets: recipients.map((j) => idOf(ctx, j)), power }
    }
  }
}
