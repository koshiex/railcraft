// Monster_W4_Nikadory_00, 4014012. The active body in stage 30127122
// uses the WithHearse decisions, distinct from its standalone encounter.
import { automatic } from '../../shared/attacks.js'
import { seats } from './recipients.js'
import { layers } from '../../shared/protection.js'
import { hasLegionAttacks } from '../../shared/formation.js'
export function nikadorHit(st, id, ctx) {
  switch (id) {
    case 5:
      return { target: 'all', scale: 0.8 }
    case 6: {
      const living = st.shared.territory == null ? (ctx ? seats(st, ctx).length : st.units.length) : 1
      return {
        position: 0,
        target: 'all',
        scale: (14 * (st.enemy.titan ? 1.2 : 1)) / living,
        split: living,
        ...(st.enemy.titan &&
          ctx &&
          automatic(ctx.enemyCfg) && {
            effect: { kind: 'imprisonment', amount: 0, delay: 0.3, chance: 0.6, turns: 1 },
          }),
      }
    }
    case 11:
      return { target: 'blast', scale: 1.6, adjacent: 1.4 }
    case 12:
      return { target: 'aggro', scale: 2.8 }
    case 13:
      return { target: 'all', scale: 1.8 }
    case 14:
      return { target: 'aggro', scale: 0.9, bounces: 10 }
  }
}
export function scriptedLegion(ctx) {
  const root = ctx.root?.enemyCfg ?? ctx.enemyCfg
  return hasLegionAttacks(root) && (!root.nextWave || !!ctx.branch?.transition)
}
// WithHearse.OnPhase1 resynchronizes bar two every third turn, including
// the fallback after an interrupted volley. Bar one resumes at the AI flag.
export function nextNikador(en, first) {
  if (en.phase === 2) {
    if (first) {
      const turn = en.nikadorTurn ?? 0
      en.nikadorTurn = (turn + 1) % 3
      if (turn === 0) return 14
      if (turn === 1) return en.nikadorReady ? 6 : 13
      return 12
    }
    return [13, 5, 11][en.nikadorTurn]
  }
  const flag = en.nikadorFlag ?? 1
  if (first && flag === 4) return 12
  en.nikadorFlag = (flag % 6) + 1
  return [12, 13, 14, 5, 6, 11][flag - 1]
}

const damageKey = 'nikador:glory'
const energyKey = 'nikador:energy'
export const titanLayers = 12

export function glory(unit) {
  return unit.buffs.find((b) => b.key === damageKey)?.stacks ?? 0
}
export function raiseGlory(unit) {
  for (const b of unit.buffs) if (b.key === damageKey || b.key === energyKey) b.stacks = 2
}

export function endPrepare(st, en) {
  if (!en.nikadorReady) return
  delete en.nikadorReady
  delete en.titan
  for (const u of st.units) u.buffs = u.buffs.filter((b) => b.key !== damageKey && b.key !== energyKey)
}

// Skill05 adds Glory after its own hit. Skill06 removes Glory after its
// split hit, before the first allied counter is resolved.
export function afterNikadorHit(st, ctx, entry, targets) {
  const en = st.enemy
  if (entry.nikador === 5) {
    endPrepare(st, en)
    // Skill 401401209 sets DelayRatio to 1.25. recover() has already
    // scheduled the base turn. Keep any other delays additive.
    en.nextAv += 2500 / en.spdCur
    en.nikadorReady = true
    if (ctx.foes[0].cfg.protection === 'titan') {
      en.titan = true
      en.armor = titanLayers
    }
    for (const i of targets) {
      st.units[i].buffs.push(
        { key: damageKey, label: 'Слава', stat: 'dmgBonus', value: 0.3, stacks: 1 },
        { key: energyKey, label: 'Слава', stat: 'energyRegen', value: 0.1, stacks: 1 },
      )
    }
  } else if (entry.nikador === 6) {
    entry.titanBonus = !!en.titan
    if (en.titan) en.armor = layers.titan
    endPrepare(st, en)
  }
}
