// Index 0 is the focus. 1 and 2 are its immediate neighbours, 3 and 4
// are further away. Effects that specify a target override the area shape.
// https://hsr.keqingmains.com/misc/speed-guide/
// https://honkai-star-rail.fandom.com/wiki/Toughness
import { layers } from '../../shared/protection.js'
const groups = Array.from({ length: 6 }, (_, n) => Array.from({ length: n }, (_, j) => j))
const neighbours = groups.map((g) => g.slice(1, 3))
const lines = groups.map((g) => [...g.filter((p) => p % 2).reverse(), ...g.filter((p) => p % 2 === 0)])

export function formation(count) {
  return lines[count]
}

// A uniformly chosen primary hits a given neighbour with probability
// proportional to how many adjacent positions could have selected it.
export function splashWeights(count) {
  const line = formation(count)
  return groups[count].map((p) => (p === line[0] || p === line.at(-1) ? 1 : 2) / (2 * (count - 1)))
}

export function affectedPositions(count, target, position) {
  if (position != null) return [position]
  if (target === 'aoe') return groups[count]
  if (target === 'adjacent') return neighbours[count]
  return groups[1]
}

// A counter has its own primary target. Moving the formation would also
// move the focus for subsequent attacks and change the identities of DoTs.
export function counterSkill(api, skill, focus = api.attacker ?? 0) {
  if (!focus) return skill
  const line = formation(api.ctx.enemyCount)
  const at = line.indexOf(focus)
  const near = line.filter((_, i) => Math.abs(i - at) === 1)
  const hits = skill.hits.map((h) => {
    if (h.target === 'single') return { ...h, position: focus }
    if (h.target === 'adjacent') return { ...h, positions: near }
    return h
  })
  return { ...skill, hits, toughness: { ...skill.toughness, focus, near } }
}

export function targetAt(st, position) {
  return position ? st.enemy.sides[position - 1] : st.enemy
}

// Before damage use the resolved cast, including any preselected bounces.
// After damage a lazy bounce can also be read from the action receipt.
// A random hit with no position gives no guaranteed extra recipient.
export function attackPositions(api) {
  const { skill, ctx, entry } = api
  if (!api.isAttack) return groups[0]
  if (api.state.rng && entry?.hits?.length) {
    const actual = hitPositions(entry, ctx.members[api.actor ?? api.index].charId)
    if (actual.length) return actual
  }
  if (skill.targetCount) return groups[Math.min(ctx.enemyCount, skill.targetCount)]
  if (skill.id === '140502') return groups[ctx.enemyCount]
  const touched = new Set()
  for (const h of skill.hits) {
    if (h.trigger || h.dmgType === 'dot' || h.additional) continue
    const positions = h.positions ?? affectedPositions(ctx.enemyCount, h.target, h.position)
    for (const position of positions) touched.add(position)
  }
  return touched.size ? [...touched] : groups[1]
}

// Distinct direct recipients, in first-hit order. Do not count a secondary
// break, a passive, or a teammate's coordinated attack a second time.
export function hitPositions(entry, charId) {
  const touched = new Set()
  for (const hit of entry.hits) {
    if (hit.charId !== charId || ['break', 'superBreak', 'dot', 'additional', 'true'].includes(hit.type))
      continue
    if (hit.positions) {
      for (const [j, p] of hit.positions.entries()) if (hit.portions[j] > 0) touched.add(p)
    } else touched.add(hit.position ?? 0)
  }
  return [...touched]
}

export function extraState(st, position) {
  return position ? targetAt(st, position) : st.shared
}

// Fugue sets the ratio on entry. The original focus only provides a scale:
// every natural or scripted break uses the current target's own bar.
export function openExo(st, ctx, position = 0) {
  if (!st.shared.exoMax) return
  const ratio = ctx.foes[position].toughness / (ctx.root ?? ctx).enemyToughness
  extraState(st, position).exo = st.shared.exoMax * ratio
}

// Opening delay is a fraction of one normal interval. On a replacement
// enemy the fraction starts at the arrival, not the start of combat.
export function arrival(foe, now = 0) {
  return {
    nextAv: now + (10000 * (foe.cfg.initialAVRatio ?? 1)) / foe.spd,
    spdCur: foe.spd,
    ...(layers[foe.cfg.protection] ? { armor: layers[foe.cfg.protection] } : {}),
  }
}
export function newSides(ctx, now = 0) {
  return Array.from({ length: ctx.enemyCount - 1 }, (_, j) => ({
    position: j + 1,
    ...arrival(ctx.foes[j + 1], now),
    debuffs: [],
    turns: 0,
    toughness: ctx.foes[j + 1].total,
    broken: false,
    exo: 0,
    breaks: 0,
    damage: 0,
  }))
}

export function copySide(s) {
  return {
    ...s,
    debuffs: s.debuffs.map((b) => ({ ...b })),
    breakControl: s.breakControl && { ...s.breakControl },
    triggers: s.triggers?.map((t) => ({ ...t })),
  }
}

export function delay(en, pct) {
  en.nextAv += (Math.abs(pct) * 10000) / en.spdCur
}

export function updateSpeed(en, now, next) {
  if (Math.abs(next - en.spdCur) < 1e-9) return
  if (en.nextAv > now) en.nextAv = now + ((en.nextAv - now) * en.spdCur) / next
  en.spdCur = next
}

// Apply DR to the enemies actually hit. For a mixed group adjust the
// mean multiplier AND the relative damage of individual crit trials.
// A bounce with no selected position is uniformly distributed in expectation.
export function distributeHit(st, ctx, hit, r, weights, bonusAgainst, ratios) {
  const f = r.factors
  if (weights && f) f.critWeights = weights
  if ((ctx.enemyCount === 1 && !bonusAgainst) || !r.total) return r
  const random =
    !hit.positions &&
    hit.position == null &&
    (hit.target === 'random' || hit.target === 'bounce' || hit.spread)
  const positions =
    hit.positions ??
    (random ? groups[ctx.enemyCount] : affectedPositions(ctx.enemyCount, hit.target, hit.position))
  if (!positions.length) return r
  if (positions.length === 1) {
    r.position = positions[0]
    if (bonusAgainst) {
      const bonus = bonusAgainst(r.position)
      r.per *= 1 + bonus / f.bonus
      r.total *= 1 + bonus / f.bonus
      f.bonus += bonus
    }
    return r
  }
  const spread = positions.length
  const rolls = weights?.length ?? Math.max(1, Math.round(f?.rolls ?? r.targets))
  const grouped = !random && rolls % spread === 0
  const n = grouped ? rolls : spread
  const shares = Array(spread).fill(0)
  const raw = grouped ? [] : null
  const fixed = ctx.enemyCfg.alwaysBroken || hit.scaling === 'true'
  const extra = bonusAgainst && positions.map(bonusAgainst)
  const changes = ratios && positions.map(ratios)
  let total = 0,
    base = 0,
    bonus = 0,
    defense = 0,
    resistance = 0,
    vulnerability = 0,
    final = 0
  for (let j = 0; j < n; j++) {
    const p = j % spread
    const dr = fixed || targetAt(st, positions[p]).broken ? 1 : 0.9
    const share = hit.spread?.[p] ?? (grouped && weights ? weights[j] : 1 / n)
    // Successive weighted subtotals keep the displayed multipliers
    // multiplicative even when several independent debuffs overlap.
    const change = changes && changes[p]
    const b = f ? 1 + ((extra?.[p] || 0) + (change?.bonus || 0)) / f.bonus : 1
    const withBase = share * (change?.baseRatio ?? 1)
    const withBonus = withBase * b
    const withDefense = withBonus * (change?.def ?? 1)
    const withResistance = withDefense * (change?.res ?? 1)
    const withVulnerability = withResistance * (change?.vuln ?? 1)
    const beforeDR = withVulnerability * (change?.final ?? 1)
    const w = dr * beforeDR
    base += withBase
    bonus += withBonus
    defense += withDefense
    resistance += withResistance
    vulnerability += withVulnerability
    final += beforeDR
    if (raw) raw.push(w)
    shares[p] += w
    total += w
  }
  r.positions = positions
  r.portions = shares.map((v) => v / total)
  const reference = fixed || targetAt(st, positions[0]).broken ? 1 : 0.9
  if (Math.abs(total - reference) > 1e-12 || extra || changes) {
    r.per *= total / reference
    r.total *= total / reference
    if (f) {
      if (extra || changes) {
        f.base *= base
        f.bonus *= bonus / base
      }
      if (changes) {
        f.def *= defense / bonus
        f.res *= resistance / defense
        f.vulnerability *= vulnerability / resistance
        f.final *= final / vulnerability
      }
      const dr = total / final
      f.toughness = Math.abs(dr - reference) < 1e-12 ? reference : dr
      if (raw && raw.some((v, j) => Math.abs(v / total - (weights?.[j] ?? 1 / n)) > 1e-12))
        f.critWeights = raw.map((v) => v / total)
    }
  }
  if (grouped && f) r.separateCrit = true
  if (
    f &&
    changes &&
    changes.some(
      (c) =>
        c?.critDmg ||
        (c?.chance != null && c.chance !== f.chance) ||
        (ctx.opts.critMode === 'always' && c != null && !!c.critLocked !== !!f.critLocked),
    )
  ) {
    // Weight chance and crit damage together. Two recipients with different
    // chances and multipliers cannot use the product of the two means.
    const damages = changes.map((c) => f.critDmg + (c?.critDmg || 0))
    const rates = changes.map((c) => c?.chance ?? f.chance)
    const certain = ctx.opts.critMode === 'always'
    const differentRates = rates.some((rate) => rate !== rates[0])
    const chance = differentRates
      ? Math.min(
          1,
          r.portions.reduce((sum, v, j) => sum + v * rates[j], 0),
        )
      : rates[0]
    const gains = damages.map((d, j) =>
      (changes[j]?.critLocked ?? f.critLocked) ? 0 : d * (certain ? 1 : rates[j]),
    )
    const mean = r.portions.reduce((sum, v, j) => sum + v * gains[j], 0)
    const expected = 1 + mean
    r.per *= expected / f.crit
    r.total *= expected / f.crit
    f.crit = expected
    f.chance = chance
    f.critDmg = certain ? mean : chance ? mean / chance : f.critDmg
    if (grouped && !certain && chance > 0 && chance < 1) {
      r.basePortions = r.portions
      if (changes.some((c) => c?.critDmg)) f.critDamages = raw.map((_, j) => damages[j % spread])
      if (differentRates) f.critRates = raw.map((_, j) => rates[j % spread])
    }
    r.portions = r.portions.map((v, j) => (v * (1 + gains[j])) / expected)
  }
  return r
}

// Attribute nested true damage, single-target DoTs and group attacks to
// their recipients without duplicating damage or modifying the combat log.
export function creditTargets(st, dmg, hit, result) {
  if (!result?.positions) {
    const pos = result?.position ?? hit?.position ?? 0
    const en = targetAt(st, pos)
    en.damage += dmg
    return pos ? 0 : 1
  }
  let main = 0
  for (let j = 0; j < result.positions.length; j++) {
    const pos = result.positions[j]
    const proportion = result.portions[j]
    targetAt(st, pos).damage += dmg * proportion
    if (!pos) main = proportion
  }
  return main
}
