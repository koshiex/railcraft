import { pickParams } from './effects.js'
import { corrode, releaseCorrosion } from './corrosion.js'

// Incoming scenarios specify a post-mitigation loss. Abilities can also pay
// HP. Neither can take the last HP from a character in this damage model.
export function longevous(unit) {
  if (unit.member.cavern === '113')
    unit.addBuff({ key: 'longevous', stat: 'critRate', value: 0.08, duration: 2, maxStacks: 2 })
}
export function consumeHp(api, target, fraction, attacked = false, enemyPacket) {
  const unit = api.forUnit(target)
  const max = unit.stats().hp
  const before = unit.custom.hpRatio ?? 1
  const after = Math.max(1 / max, before - fraction)
  // The four-piece set triggers on being attacked (even through a
  // shield) or on voluntary HP consumption, never on DoT or redirection.
  if (attacked || (!enemyPacket && before > after + 1e-10)) longevous(unit)
  if (!(before > after + 1e-10)) return
  unit.custom.hpRatio = after
  if (attacked && enemyPacket?.directId)
    corrode(unit.custom, before, after, enemyPacket.directId, enemyPacket.directPhase)
  const loss = {
    target,
    source: api.index,
    attacked,
    enemyDamage: !!enemyPacket,
    indirect: !!enemyPacket?.indirect,
    fraction,
    before,
    after,
    amount: max * (before - after),
  }
  for (const m of api.ctx.members) {
    if (!m.hooks.onHpLoss) continue
    const owner = api.forUnit(m.idx)
    m.hooks.onHpLoss(owner, loss)
  }
}

// Character HP is shared with Blade/Jingliu. Memosprites have their own
// ratios. A max-HP change preserves the current ratio, never a free heal.
export function party(api) {
  const result = []
  for (const member of api.ctx.members) {
    const pool = api.state.custom[member.charId]
    const i = member.idx
    const max = api.stats(i).hp
    result.push({ key: String(i), i, max, pool })
    // Demiurge is out of bounds. Its HP mirrors Cyrene's, so there
    // must never be a second drain or heal on that same health pool.
    if (pool.sprite && pool.sprite.kind !== 'demiurge') {
      const pet = pool.sprite
      // Ica inherits half the initial HP, but gets the entire flat bonus
      // from After Rain. Netherwing instead has a fixed HP pool.
      const flat = pet.kind === 'netherwing' ? 0 : (api.getBuff('hya:flat', i)?.value ?? 0)
      const petMax = (max - flat) * pet.pct + pet.flat + flat
      result.push({ key: 'm' + i, i, kind: pet.kind, max: petMax, pool: pet })
    }
  }
  return result
}

export function notify(api, name, event) {
  for (const m of api.ctx.members) {
    if (m.hooks[name]) m.hooks[name](api.forUnit(m.idx), event)
  }
}

export function drainSprite(api, target, fraction, directId, directPhase) {
  const before = target.pool.hpRatio
  const after = Math.max(0, before - fraction)
  if (before <= after) return 0
  target.pool.hpRatio = after
  if (directId) corrode(target.pool, before, after, directId, directPhase)
  const amount = (before - after) * target.max
  notify(api, 'onSpriteHpLoss', { target: target.i, kind: target.kind, before, after, amount })
  return amount
}

export function recoverable(pool, amount) {
  return Math.max(0, Math.min(amount, (pool.hpLimit ?? 1) - (pool.hpRatio ?? 1)))
}

// Healing tallies and Newbud include overheal. Only actual recovery can
// change a unit's HP ratio. Netherwing's exit heal is explicitly excluded.
export function restore(api, t, base, noNewbud = false, outgoing = 0, fixed = false) {
  if (t.pool.abducted) return 0
  const before = t.pool.hpRatio ?? 1
  const bonus = api.member.charId === '1409' && before <= 0.5 ? 0.25 : 0
  const cast = api.findMember('1407')
  const received =
    1 +
    (cast >= 0 && api.ctx.members[cast].eidolon >= 4 ? 0.2 : 0) +
    (t.kind ? 0 : t.pool.incomingBonus || 0) +
    (!t.kind && api.ctx.members[t.i].charId === '1507' && api.state.custom['1507']?.fury ? 0.5 : 0) +
    (!t.kind && api.ctx.members[t.i].charId === '1205' ? 0.2 : 0) -
    (api.state.enemy.samEnergy && api.index !== t.i ? 0.9 : 0)
  // IsHealRallyHP supplies an absolute amount. It has no healer,
  // so it cannot trigger the caster's cone or relic heal effects.
  const amount = fixed ? base : base * (1 + api.stats().outgoingHeal + bonus + outgoing) * received
  t.pool.hpRatio = before + recoverable(t.pool, amount / t.max)
  const u = api.unit.custom
  u.healing = (u.healing ?? 0) + amount
  const restored = (t.pool.hpRatio - before) * t.max
  if (restored > 0 && t.pool.cocoon) delete t.pool.cocoon
  if (restored > 0 && t.pool.rallyHP != null) releaseCorrosion(t.pool)
  u.restored = (u.restored ?? 0) + restored
  if (api.ctx.opts.details && api.entry) {
    const records = (api.entry.heals ??= [])
    records.push({
      source: api.member.charId,
      target: api.ctx.members[t.i].charId,
      ...(t.kind ? { memo: true } : {}),
      max: t.max,
      before: before * t.max,
      after: t.pool.hpRatio * t.max,
      healing: amount,
      restored,
    })
  }
  const cone = api.member.member.lightcone
  if (!fixed && cone?.id === '23017' && !t.kind) {
    const p = pickParams(api.ctx.data.lightcones[cone.id].params, cone.superimposition)
    api.addBuff({ key: 'fright:heal', stat: 'atkPct', value: p[2], maxStacks: p[3], duration: p[4] }, t.i)
  }
  if (
    !fixed &&
    t.i !== api.index &&
    api.member.cavern === '125' &&
    api.custom.rainSetTurn !== api.unit.turns
  ) {
    api.custom.rainSetTurn = api.unit.turns
    api.addBuff({ key: 'rainset:spd', stat: 'spdPct', value: 0.06, duration: 2, label: 'Богиня грома' })
    api.addBuff(
      {
        key: 'rainset:crit',
        stat: 'critDmg',
        value: 0.15,
        duration: 2,
        tickOnCaster: true,
        label: 'Богиня грома',
      },
      'team',
    )
  }
  notify(api, 'onRestored', {
    source: api.index,
    target: t.i,
    key: t.key,
    kind: t.kind,
    amount,
    before,
    after: t.pool.hpRatio,
    noNewbud,
  })
  return amount
}

// A return from the downed state and an ordinary heal triggered by
// surviving the attack are different events. Use the original HP packet.
export function killingBlow(api, i = api.index) {
  const hits = api.entry?.incoming ?? api.dot?.incoming
  return !!hits?.some((h) => h.charId === api.ctx.members[i].charId && h.damage?.lethal)
}
export function character(api, i = api.index) {
  return { i, max: api.stats(i).hp, pool: api.state.custom[api.ctx.members[i].charId], key: String(i) }
}
export function lowest(targets) {
  return targets.reduce((a, b) => ((a.pool.hpRatio ?? 1) <= (b.pool.hpRatio ?? 1) ? a : b))
}
