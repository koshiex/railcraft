// Monster_W4_Harpy_00, Monster_W4_Manta_00 and Monster_W2_Beast01_03.
// Source 957e082, SkillList and the AI/Ability files for the Hall variants.
// https://starrail.honeyhunterworld.com/meteoric-eagle-enemy/?lang=EN
import { skillInfo } from '../../shared/attacks.js'
import { hitPositions, targetAt } from './targets.js'
import { frozenAt } from './equipment.js'
import { uniform } from './random.js'

const eagle = 402201001
const lady = 4053010
const attendant = 4052010
const dog = 3002030

function addLayer(en) {
  const [limit] = skillInfo(300203003).params
  en.soda = Math.min(limit, (en.soda ?? 0) + 1)
}

function nextToDance(st, ctx, p) {
  const f = ctx.foes[p].cfg
  const alive = ctx.foes.some(
    ({ cfg }, q) => cfg.attackId === lady && targetAt(st, q).dancing && !targetAt(st, q).defeat,
  )
  const [normal] = skillInfo(
    { 4053010: 405301006, 4052010: 405201003, 4053020: 405302006, 4052020: 405202004 }[f.attackId],
  ).params
  return normal - (alive ? skillInfo(405301004).params[0] : 0)
}

// The trigger is an action, not a hit or a segment. A new DoT tick
// counts for a Hound but not for the wave attendants' action gauge.
export function alliesHit(st, ctx, event) {
  for (const h of event.hits) {
    if (h.type !== 'dot' || !(h.dmg > 0)) continue
    for (const [i, p] of (h.positions ?? [h.position ?? event.position ?? 0]).entries())
      if ((h.portions?.[i] ?? 1) > 0 && ctx.foes[p]?.cfg.attackId === dog) addLayer(targetAt(st, p))
  }
  const touched = new Set(hitPositions(event, event.charId))
  // An egg's barrier may have zeroed just its own share of a mixed AoE.
  // The original direct action still counts, once per target.
  if (ctx.hasBrood && event.barriers)
    for (const slot of event.barriers) touched.add(st.field.slots.indexOf(slot))
  for (const p of touched) {
    const id = ctx.foes[p]?.cfg.attackId
    if (id === dog) addLayer(targetAt(st, p))
    if (id !== lady && id !== attendant && id !== 4053020 && id !== 4052020) continue
    if (!['A', 'E', 'A+', 'E+', 'E×2', 'Q', 'M'].includes(event.action) && !event.hits.some((h) => h.memo))
      continue
    const en = targetAt(st, p)
    if (!en || en.defeat || en.broken || en.broodLeader) continue
    const limit = nextToDance(st, ctx, p)
    en.dance = (en.dance ?? 0) + 1
    if (en.dance < limit) continue
    en.dance = 0
    if (frozenAt(st, p)) continue
    en.nextAv = st.av
    ;(event.waveAdvances ??= []).push({ position: st.field?.slots[p] ?? p, limit })
  }
}

function eagles(st, ctx, p, en) {
  // OnListenAfterSkillUse wakes other Harpies. A flock cannot start
  // with a support action, or reuse Skill02 on consecutive turns.
  if (en.eagleReady && (en.rideCooldown ?? 0) <= en.turns) {
    const free = ctx.foes.flatMap(({ cfg }, q) => {
      const ally = targetAt(st, q)
      return q === p || ally.defeat || ally.stormride || ally.riding || cfg.reactive ? [] : [q]
    })
    const preferred = free.filter((q) => ctx.foes[q].cfg.elite)
    const pool = preferred.length ? preferred : free
    if (pool.length) {
      const q =
        pool.length > 1 && st.rng ? pool[Math.floor(uniform(st, 'enemy:stormride') * pool.length)] : pool[0]
      en.rideCooldown = en.turns + 12
      targetAt(st, q).stormride = true
      return { id: 402201002, target: 'prepare', helping: st.field?.slots[q] ?? q }
    }
  }
  return { id: 402201001 }
}
export function allyStep(st, ctx, p, step) {
  const id = typeof step === 'number' ? step : step.id
  const en = targetAt(st, p)
  if (id === eagle) {
    const move = eagles(st, ctx, p, en)
    for (const [q, { cfg }] of ctx.foes.entries())
      if (cfg.attackId === eagle) targetAt(st, q).eagleReady = true
    return move
  }
  if (id === 300203001) {
    const [scale, per] = skillInfo(id).params
    return { id, scale: scale + per * (en.soda ?? 0), soda: en.soda ?? 0 }
  }
  if (id === 405301004) en.dancing = true
  return step
}
export function ride(st, en, acted) {
  if (en.riding) {
    delete en.riding
    return
  }
  if (!en.stormride || !acted || en.broken || en.defeat) return
  delete en.stormride
  en.riding = true
  en.nextAv = st.av
}
