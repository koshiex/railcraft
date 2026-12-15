// Monster_W4_Claymore_04_Skill03_Charge and SkillP01_InsertAbility.
// https://starrail.honeyhunterworld.com/lighthouse-enemy/?lang=EN
import { skillInfo } from '../../shared/attacks.js'
import { delay, extraState, targetAt, updateSpeed } from './targets.js'

const lighthouse = 8033020
const [maxLevel] = skillInfo(803302003).params
const [reduction, , , duration, setback] = skillInfo(803302005).params

// Enhanced and Protect_Weakness apply to the entire enemy team, including
// later arrivals. A compact formation can move the caster between seats.
export function beaconFactor(st, ctx) {
  let factor = 1
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (ctx.foes[p].cfg.attackId !== lighthouse) continue
    const en = targetAt(st, p)
    if (!en.defeat && en.levels) factor *= 1 - reduction * en.levels
  }
  return factor
}

// OnListenAfterAttack observes one completed enemy attack, including an
// ally's follow-up. The charged release already consumed its own levels.
export function feedBeacon(st, ctx, event) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (ctx.foes[p].cfg.attackId !== lighthouse) continue
    const en = targetAt(st, p)
    if (en.defeat || !en.levels || en.levels >= maxLevel) continue
    en.levels++
    event.beacon = { source: st.field?.slots[p] ?? p, levels: en.levels }
  }
}

function dispelControl(st, ctx, p, en) {
  const extra = extraState(st, p)
  delete extra.breakControl
  delete extra.skipFrozenTurn
  delete extra.skipControlledTurn
  for (const hero of Object.values(st.custom)) {
    if (hero.frozen?.[p]) hero.frozen[p] = 0
    if (!p && hero.freeze) hero.freeze = false
  }
  const remaining = en.debuffs.filter((b) => b.key !== 'welt:prison' && b.key !== 'break:prison')
  if (remaining.length === en.debuffs.length) return
  en.debuffs = remaining
  const slow = remaining.reduce((sum, b) => sum + (b.stat === 'slow' ? b.value * b.stacks : b.slow || 0), 0)
  updateSpeed(en, st.av, Math.max(1, ctx.foes[p].spd * (1 - slow)))
}

// The attack that depleted Honor still faced the last 5% reduction. The
// following attack sees no protection and an additive vulnerability.
export function strikeBeacon(st, ctx, p, event) {
  const en = targetAt(st, p)
  en.levels--
  event.beacon = { source: st.field?.slots[p] ?? p, levels: en.levels }
  if (en.levels) return
  event.beacon.disrupted = true
  delete en.charging
  en.attackTurn = 0
  dispelControl(st, ctx, p, en)
  delay(en, setback)
  for (let i = 0; i < ctx.enemyCount; i++) {
    const target = targetAt(st, i)
    if (!target.defeat) target.beaconFallen = duration
  }
}
