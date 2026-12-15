// Forced enemy deaths can trigger extra damage on the enemy side.
// No attack is attributed to a hero and it cannot pay out hit energy.
import { formation, delay, targetAt, openExo } from './targets.js'
import { normalHit } from './formula.js'
import { armorMultiplier } from './war-armor.js'
import { deductEnemyHP } from './enemy-health.js'
import { breakReplication } from './swarm.js'
import { effectChance, roll } from './random.js'
import { effectHitRate, skillInfo } from '../../shared/attacks.js'

function dragonfish(st, ctx, source, p, slot) {
  const [, base, amount, turns] = skillInfo(201201002).params
  const en = targetAt(st, p)
  const chance = effectChance(
    base,
    effectHitRate(source.level, source.attackGroup),
    ctx.foes[p].cfg.effectRes ?? 0,
  )
  const success = st.rng ? roll(st, 'enemy:fish:' + slot, chance) : chance > 0
  if (success && !en.defeat) {
    st.shared.localModifiers = true
    const key = 'dragonfish:' + slot
    const mark = {
      key,
      label: 'Взрыв рыбы-дракона',
      stat: 'defShred',
      value: amount,
      stacks: 1,
      local: true,
      remaining: turns,
      appliedIn: en.inTurn ? en.turns : -1,
    }
    const old = en.debuffs.findIndex((b) => b.key === key)
    if (old >= 0) en.debuffs[old] = mark
    else en.debuffs.push(mark)
    return amount
  }
  return 0
}
function impact(st, ctx, p, bag, source, element, multiplier, kind) {
  const { cfg, level } = ctx.foes[p]
  const E = ctx.enemyCfg
  const damage = normalHit({
    scalingValue: source.maxHp ?? 0,
    multiplier,
    attackerLevel: source.level,
    targetLevel: level,
    res: cfg.res[element] ?? 0.2,
    resShred: (bag.resShred ?? 0) + (bag['resShred_' + element] ?? 0) + (E.extraResShred ?? 0),
    defShred: (bag.defShred ?? 0) + (E.extraDefShred ?? 0),
    vulnerability: [bag.vuln, bag['vuln_' + element], E.extraVuln],
    // Enemy-on-enemy environmental damage. The stage 12.1.2 frame at
    // 3:30 is consistent with DEF and RES but no extra 0.9 (see NOTICE).
    toughnessDR: 0,
    finalMultiplier: armorMultiplier(st, ctx, p),
  }).damage
  const paid = cfg.maxHp && source.maxHp ? deductEnemyHP(st, ctx, p, damage, kind) : 0
  return { damage, paid }
}
export function blast(st, ctx, source, p, bag, slot, kind = 'sting') {
  const fish = source.attackId === 2012010
  const foam = kind === 'foam'
  const child = kind === 'brood'
  const hound = kind === 'hound'
  const hype = kind === 'hype' ? skillInfo(501301005).params : null
  const element = hype
    ? 'Imaginary'
    : fish
      ? 'Fire'
      : foam
        ? 'Ice'
        : child
          ? 'Quantum'
          : hound
            ? 'Physical'
            : 'Wind'
  const params = fish
    ? skillInfo(201201002).params
    : foam
      ? skillInfo(405201002).params
      : child
        ? skillInfo(405202003).params
        : null
  const en = targetAt(st, p)
  const { weak } = ctx.foes[p]
  const mult = hype ? hype[5] : hound ? skillInfo(300203002).params[5] : (params?.[0] ?? 0.15)
  if (en.broodBarrier)
    return { kind, position: st.field?.slots[p] ?? p, damage: 0, paid: 0, bar: 0, blocked: true }
  const { damage, paid } = impact(st, ctx, p, bag, source, element, mult, fish ? 'fish' : kind)
  const gauge = hype ? hype[6] : fish ? params[4] : foam || child ? params[1] : 30
  const locked = en.broodRain || (en.charging && ctx.foes[p].cfg.attackId === 3003020)
  const bar =
    !en.broken && !en.sanctionTurns && !locked && (weak[element] || bag['weak_' + element])
      ? Math.min(gauge, en.toughness)
      : 0
  if (bar) {
    en.toughness -= bar
    if (!en.toughness && !en.defeat) {
      en.broken = true
      breakReplication(en)
      en.breaks++
      openExo(st, ctx, p)
      delay(en, 0.25)
    }
  }
  let stacks = 0
  if (!fish && kind === 'sting' && !en.defeat) {
    const key = 'sting:vuln'
    let mark = en.debuffs.find((b) => b.key === key)
    if (!mark) {
      st.shared.localModifiers = true
      mark = { key, label: 'Взрыв жаложука', stat: 'vuln', value: 0.1, stacks: 0, local: true }
      en.debuffs.push(mark)
    }
    stacks = mark.stacks = Math.min(10, mark.stacks + 1)
    mark.remaining = 3
    mark.appliedIn = en.inTurn ? en.turns : undefined
  }
  return {
    ...(kind !== 'sting' && { kind }),
    position: st.field?.slots[p] ?? p,
    damage,
    paid: Math.round(paid * 10) / 10,
    bar: bar / 3,
    stacks,
    ...(fish ? { kind: 'fish', defDown: dragonfish(st, ctx, source, p, slot) } : {}),
  }
}
export function burstFollowers(st, ctx, enemyBag) {
  // A lethal hit appends to the defeat queue. Each creature can only
  // enter it once. Dismissal by the summoner is not a natural defeat.
  for (const dead of st.shared.defeated) {
    if (!dead || st.enemy.defeat) continue
    const burst = []
    for (let p = 0; p < ctx.enemyCount; p++) {
      if (targetAt(st, p).defeat) continue
      burst.push(blast(st, ctx, ctx.foes[dead].cfg, p, enemyBag(st, p), st.field.slots[dead]))
    }
    targetAt(st, dead).defeat.burst = burst
  }
}

function status(st, en, key, label, stat, value, turns) {
  st.shared.localModifiers = true
  const row = {
    key,
    label,
    stat,
    value,
    stacks: 1,
    local: true,
    remaining: turns,
    appliedIn: en.inTurn ? en.turns : -1,
  }
  const previous = en.debuffs.findIndex((b) => b.key === key)
  if (previous < 0) en.debuffs.push(row)
  else en.debuffs[previous] = row
  return row
}

// Monster_W2_Mecha02_02 and Monster_W2_Beast01_03. Unlike a dismissal,
// a real kill of an attendant or a hound can start a chain of defeats.
export function burstEscorts(st, ctx, enemyBag, refresh) {
  for (const dead of st.shared.defeated) {
    const source = ctx.foes[dead].cfg
    const child = source.attackId === 4052020
    if (!child && source.attackId !== 4052010 && source.attackId !== 3002030) continue
    const hound = source.attackId === 3002030
    const line = formation(ctx.enemyCount)
    const at = line.indexOf(dead)
    const dying = targetAt(st, dead)
    const burst = (dying.defeat.burst = [])
    for (const [idx, p] of line.entries()) {
      const en = targetAt(st, p)
      if (en.defeat || ((hound || child) && Math.abs(idx - at) !== 1)) continue
      const hit = blast(
        st,
        ctx,
        source,
        p,
        enemyBag(st, p),
        st.field.slots[dead],
        hound ? 'hound' : child ? 'brood' : 'foam',
      )
      burst.push(hit)
      if (!hound || en.defeat) continue
      const [life, speed, turns, bleed, cap] = skillInfo(300203002).params
      hit.speed = speed
      status(st, en, 'soda:haste', 'Возлияние сладости', 'slow', -speed, life)
      refresh(st, ctx, p)
      const previous = en.debuffs.find((b) => b.key === 'soda:bleed')
      const layers = Math.min(skillInfo(300203003).params[0], (previous?.stacks ?? 0) + (dying.soda ?? 0))
      if (layers) {
        const dot = status(st, en, 'soda:bleed', 'Кровотечение от гончей', 'sodaBleed', bleed, turns)
        dot.stacks = hit.bleed = layers
        dot.cap = source.maxHp * cap
      }
    }
  }
}

export function tickSoda(st, ctx, p, bag) {
  const en = targetAt(st, p)
  const dot = en.debuffs.find((d) => d.key === 'soda:bleed')
  if (!dot || en.defeat) return
  const self = ctx.foes[p].cfg
  const amount = Math.min(dot.cap, self.maxHp * dot.value * dot.stacks)
  const hit = impact(st, ctx, p, bag(st, p), self, 'Physical', amount / self.maxHp, 'soda')
  return { kind: 'soda', position: st.field.slots[p], ...hit, count: dot.stacks }
}

// Each projectile that contacts a shield can reflect independently. The
// shield is still depleted once over the aggregated equal-sized packets.
export function reflectDrink(st, ctx, p, hit, packets, bag) {
  const en = targetAt(st, p)
  const self = ctx.foes[p].cfg
  if (en.defeat || !self.maxHp || !ctx.enemyCfg.defeatAll) return
  const [, portion, base, shred, turns] = skillInfo(hit.id).params
  const chance = effectChance(base, effectHitRate(self.level, self.attackGroup), self.effectRes ?? 0)
  let count = 0,
    damage = 0,
    paid = 0,
    defDown = 0
  for (const packet of packets) {
    const d = packet.damage
    if (!d?.shieldBefore || packet.indirect) continue
    const n = packet.count ?? 1
    const per = (d.taken + (d.absorbed ?? 0) + (d.blocked ?? 0)) / n
    for (let i = 0; i < n && i * per < d.shieldBefore && !en.defeat; i++) {
      const splash = impact(st, ctx, p, bag(st, p), self, 'Ice', portion, 'reflection')
      count++
      damage += splash.damage
      paid += splash.paid
      if (!en.defeat && (st.rng ? roll(st, 'enemy:reflected', chance) : chance > 0)) {
        status(st, en, 'soda:def', 'Отражённый напиток', 'defShred', shred, turns)
        defDown = shred
      }
    }
  }
  if (count) return { kind: 'reflection', position: st.field.slots[p], count, damage, paid, defDown }
}
