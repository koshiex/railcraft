// Howling Casket, MoC 1037. Monster_W2_Lycan_00 owns the common
// counter, Monster_W2_LycanMecha_00 owns the two sets of actions.
// https://wiki.hoyolab.com/pc/hsr/entry/3015?lang=en-us
// https://myhsr.wiki/monster/2033010
import { skillInfo } from '../../shared/attacks.js'
import { controlReleased, incomingChance, markApplied } from './enemy-effects.js'
import { frozenAt } from './equipment.js'
import { hitPositions, targetAt } from './targets.js'

const casket = 2033010,
  moon = 203301003,
  poison = 203301004,
  algorithm = 203301005
const [initial, reduction] = skillInfo(203301006).params
const max = initial - reduction
const [haste] = skillInfo(moon).params
const [chance, , , scale] = skillInfo(poison).params
// The elite creates event 20011 (60 SPD, one full interval). 20009
// at 105 SPD is the different timer used by ordinary Wolftroopers.
const interval = 10000 / 60

const slot = (st, p) => st.field?.slots[p] ?? p
function record(st, p, kind, count = 0) {
  return { kind, count, max, position: slot(st, p) }
}

// Each of 4.1.1, 4.1.2, and 4.2.2 has one eligible creature. Each
// enemy attack contributes once, including attacks by the other species.
export function lycanAttack(st, ctx, entry) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (ctx.foes[p].cfg.attackId !== casket) continue
    const en = targetAt(st, p)
    if (en.defeat || en.broken || en.lycanUntil != null || en.lycanCount === max) continue
    en.lycanCount = (en.lycanCount ?? 0) + 1
    entry.lycan = record(st, p, 'stack', en.lycanCount)
  }
}

export function insertLycan(st, ctx) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.lycanCount !== max || en.defeat || en.broken || en.inTurn || frozenAt(st, p)) continue
    en.lycanCount = 0
    en.lycanHaste = haste
    en.lycanNext = poison
    en.lycanUntil = st.av + interval
    const lycan = { ...record(st, p, 'start', max), haste, until: en.lycanUntil }
    return { p, step: { id: moon, target: 'prepare', reaction: true, lycan } }
  }
}

export function nextLycan(st, ctx) {
  let soonest = Infinity
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (!en.defeat && en.lycanUntil < soonest) soonest = en.lycanUntil
  }
  return soonest
}

function reset(en) {
  delete en.lycanCount
  delete en.lycanHaste
  delete en.lycanUntil
  delete en.lycanNext
}

export function endLycan(st, ctx, refresh) {
  const ended = []
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.defeat || en.lycanUntil == null || en.lycanUntil > st.av + 1e-9) continue
    reset(en)
    refresh(st, ctx, p)
    ended.push({ position: p, lycan: record(st, p, 'end') })
  }
  return ended
}

export function breakLycan(st, ctx, p, refresh, entry) {
  const en = targetAt(st, p)
  const raging = en.lycanUntil != null
  reset(en)
  if (!raging) return
  refresh(st, ctx, p)
  if (entry) entry.lycan = record(st, p, 'break')
}

// RageStatus removes OneMorePerTurn and sets the AI flag to 4. The
// next turn advances it to 5, then back to 4 until the countdown ends.
export function lycanPlan(st, ctx, p, steps) {
  const en = targetAt(st, p)
  if (!en.lycanNext) return steps
  if (en.lycanNext === poison) {
    en.lycanNext = algorithm
    return [{ id: poison, target: 'all', scale, effect: { kind: 'fearPre', turns: 2, chance } }]
  }
  en.lycanNext = poison
  return [{ id: algorithm, target: 'blast', bonus: 'fear', hits: 3 }]
}

// MCommon_FearPre counts the victim's turns. Its second turn converts
// the precursor without another effect hit roll. After missing that turn
// the hero is disabled until the next turn starts.
export function lycanTurn(api) {
  const threats = api.custom.threats
  if (!threats) return
  if (threats.fear?.left === 1) {
    delete threats.fear
    controlReleased(api)
  }
  if (!threats.fearPre || --threats.fearPre.left > 0) return
  delete threats.fearPre
  if (!incomingChance(api, {}, 'fear', 1, 0, true).chance) return
  markApplied(api, 'fear')
  threats.fear = { left: 2 }
}

export function lycanHit(api, entry) {
  const { custom, state } = api
  for (const pool of [custom, custom.sprite]) {
    const pre = pool?.threats?.fearPre
    if (!pre) continue
    const hits = entry.hits.filter(
      (h) => !h.uncertainTarget && !h.additional && !!h.memo === (pool === custom.sprite),
    )
    if (hitPositions({ hits }, api.member.charId).some((p) => slot(state, p) === pre.slot))
      delete pool.threats.fearPre
  }
}

// RemoveWhenCasterDead is present on Terror Grip only. Control that
// already took effect survives the death of the caster.
export function lycanDeath(st, ctx, p) {
  reset(targetAt(st, p))
  for (const m of ctx.members) {
    const hero = st.custom[m.charId]
    for (const pool of [hero, hero.sprite]) {
      if (pool?.threats?.fearPre?.slot === slot(st, p)) delete pool.threats.fearPre
    }
  }
}
