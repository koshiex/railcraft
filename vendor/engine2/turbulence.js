import { adjustDamage } from './target-rules.js'
import { uniform } from './random.js'
import { creditTargets } from './targets.js'

// Echo of Darkness, Memory of Chaos 1037, stage event 30150.
// https://www.hoyolab.com/article/47394097
// https://github.com/DimbreathBot/TurnBasedGameData/blob/957e082a26122ad5a9f41d7b7746a363c7fcef25/Config/ConfigAbility/BattleEventAbility_2.json#L29704-L30325
export function echo(ctx) {
  const amounts = ctx.foes.map(
    ({ cfg }) => cfg.maxHp * (cfg.boss ? 0.012 : cfg.elite === false ? 0.12 : 0.02),
  )
  const sum = amounts.reduce((v, n) => v + n, 0)
  return {
    amounts,
    mean: sum / amounts.length,
    positions: amounts.map((_, i) => i),
    portions: amounts.map((v) => v / sum),
  }
}

export function gainEcho(st, slot) {
  if (
    slot === 'basic' ||
    slot === 'enhancedBasic' ||
    slot === 'enhancedBasic2' ||
    slot === 'enhancedBasic3'
  ) {
    st.echo.charge = Math.min(15, st.echo.charge + 1)
  }
}

// This is stage damage. It neither inherits attacker modifiers nor starts
// an attack. In a finite group each strike only considers living targets.
export function triggerEcho(st, ctx, onImpact) {
  const { charge } = st.echo
  st.echo.nextAv += ctx.battle.avPerCycle
  if (!charge) return
  const { amounts } = ctx.echo
  let { mean, positions, portions } = ctx.echo
  const hits = []
  let damage = 0
  for (let j = 0; j < charge; j++) {
    if (onImpact && st.shared.defeated) {
      positions = positions.filter((p) => !st.shared.defeated.includes(p))
      if (!positions.length) break
      const sum = positions.reduce((v, p) => v + amounts[p], 0)
      mean = sum / positions.length
      portions = positions.map((p) => amounts[p] / sum)
    }
    const position = st.rng ? positions[Math.floor(uniform(st, 'stage:echo') * positions.length)] : undefined
    const hit = {
      charId: null,
      element: 'Physical',
      type: 'true',
      ...(position == null ? { positions, portions, dmg: mean } : { position, dmg: amounts[position] }),
    }
    if (ctx.adjustDamage) hit.dmg = adjustDamage(st, ctx, 'echo', hit.dmg, hit, hit, hit)
    damage += hit.dmg
    creditTargets(st, hit.dmg, null, hit)
    hits.push(hit)
    if (onImpact) onImpact(st, ctx, null, 'true')
  }
  st.echo.charge = 0
  st.echo.lastVolley = st.av
  st.echo.hits += hits.length
  st.echo.damage += damage
  st.byType.true += damage
  st.dmg += damage
  if (st.reachedAt == null && ctx.battle.targetDamage && st.dmg >= ctx.battle.targetDamage)
    st.reachedAt = st.av
  return {
    av: st.av,
    action: 'turbulence',
    actor: 'Эхо тьмы',
    charId: null,
    skillName: 'Турбулентность памяти',
    damage,
    hits,
  }
}
