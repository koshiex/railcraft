// Memory Zone Meme 3014020 and Sombrous Sepulcher 3012030, MoC 1037.
// Monster_W3_Death_00 and Monster_W3_DeathPart_00, revision 957e082.
// https://honkai-star-rail.fandom.com/wiki/Sombrous_Sepulcher
import { skillInfo } from '../../shared/attacks.js'
import { frozenAt } from './equipment.js'
import { uniform } from './random.js'
import { extraState, targetAt } from './targets.js'

const death = 3014020,
  tomb = 3012030
const kiss = 301402001,
  rain = 301402002,
  eulogy = 301402003,
  sunset = 301402004
const eventide = 301402005,
  moonrise = 301402006,
  dissolution = 301402007
const [bonus, turns] = skillInfo(eulogy).params
const [heal, energy] = skillInfo(eventide).params
const [delay] = skillInfo(301402008).params
const [threshold] = skillInfo(301402009).params
const [segments] = skillInfo(301203003).params
const actions = new Set([
  'basic',
  'enhancedBasic',
  'enhancedBasic2',
  'enhancedBasic3',
  'skill',
  'enhancedSkill',
  'ult',
])

function eligible(st, ctx, i) {
  return (
    !st.custom[ctx.members[i].charId].abducted && (st.shared.territory == null || st.shared.territory === i)
  )
}

// OnListenAfterSkillUse. A support action counts, a follow-up, spirit
// attack and Elation Skill do not. Replace marks instead of mutating an
// array shared by two search branches.
export function onDreamCast(st, ctx, i, rs, code) {
  if (!actions.has(rs.slot) || code === 'F' || code === 'M' || !eligible(st, ctx, i)) return
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (ctx.foes[p].cfg.attackId !== death) continue
    const en = targetAt(st, p)
    if (en.defeat || en.broken || frozenAt(st, p) || extraState(st, p).skipControlledTurn) continue
    if (en.sunset != null && en.sunset < threshold) {
      if (++en.sunset === threshold) en.eventide = i
    } else if (en.night && en.night.length < 2 && !en.night.includes(i)) en.night = [...en.night, i]
  }
}

function endHunt(en) {
  delete en.sunset
  delete en.eventide
  delete en.eulogyTurn
}

export function breakDream(st, ctx, p) {
  const en = targetAt(st, p)
  if (en.sunset != null) en.attackTurn = 1
  endHunt(en)
  // Nightfall is ChargeShoot. Its OnBeingBreak callback is empty.
}

export function beginNight(st, ctx, p) {
  const en = targetAt(st, p)
  endHunt(en)
  // The phase transition already performed Skill06 at zero delay.
  en.attackTurn = 1
  en.night = []
}

function draw(st, pool, n, channel) {
  const picks = []
  while (pool.length && picks.length < n) {
    const j = st.rng && pool.length > 1 ? Math.floor(uniform(st, channel) * pool.length) : 0
    picks.push(pool.splice(j, 1)[0])
  }
  return picks
}

// Skill07 targets a random pair only when nobody acted. With two
// sleepers the tombs assign themselves distinct occupants at random.
function capture(st, ctx, p, id, marked) {
  const en = targetAt(st, p)
  endHunt(en)
  delete en.night
  let pool = marked.filter((i) => eligible(st, ctx, i))
  if (!pool.length && id === dissolution) {
    const all = ctx.members.map((m) => m.idx).filter((i) => eligible(st, ctx, i))
    pool = draw(st, all, 2, 'enemy:night')
  }
  const victims = draw(st, pool, 5 - ctx.enemyCount, 'enemy:tomb')
  const captives = victims.map((i) => ctx.members[i].charId)
  return { id, target: 'prepare', summon: 'tombs', victims, dream: { kind: 'sleep', captives } }
}

export function insertDream(st, ctx) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.eventide == null || en.defeat || en.inTurn) continue
    if (en.broken || frozenAt(st, p) || extraState(st, p).skipControlledTurn) continue
    const step = capture(st, ctx, p, eventide, [en.eventide])
    return { p, step: { ...step, reaction: true } }
  }
}

export function dreamStep(st, ctx, p, step) {
  if (!ctx.escorts?.[st.field?.slots[p]]) return step
  const en = targetAt(st, p)
  const id = typeof step === 'number' ? step : step.id
  if (id === sunset) {
    if (en.sunset == null) {
      en.sunset = 0
      return { ...step, id, dream: { kind: 'hunt' } }
    }
    // AIFlag 4 substitutes the ordinary hit if Sunset is still active.
    return kiss
  }
  if (id === moonrise) {
    en.night = []
    return { ...step, id, dream: { kind: 'night' } }
  }
  if (id === dissolution) return capture(st, ctx, p, id, en.night ?? [])
  const offer =
    en.phase === 2 ? en.attackTurn % 4 === 3 && id === rain : en.attackTurn % 3 === 0 && id === kiss
  if (offer && ctx.enemyCount === 1) {
    en.eulogyTurn = en.attackTurn + turns
    return { id: eulogy, target: 'prepare', dream: { kind: 'buff', bonus } }
  }
  if (en.attackTurn === en.eulogyTurn && (id === kiss || id === rain))
    return { ...step, id, scale: skillInfo(id).params[0] * (1 + bonus) }
  return step
}

// MuteSpeed and LockTargetActionDelay on the avatar and its battle
// event. A countdown, the shared Aha Moment and another master's
// Souldragon remain independent.
const summons = new Set([
  'jy:lord',
  'topaz:numby',
  'fuyuan',
  'aglaea:garmentmaker',
  'evernight:evey',
  'summer:songbirds',
  'cast:netherwing',
])
function attached(st, t, i) {
  if (t.id === 'dan:souldragon') return st.custom['1414']?.bondmate === i
  return t.owner === i && (summons.has(t.id) || t.id === 'mem:' + i)
}

export function tombSpawn(st, ctx, p, step, empty, combatStats) {
  const owner = st.field.slots[p]
  const incoming = []
  for (const [k, i] of step.victims.entries()) {
    const slot = empty[k]
    if (slot == null || !eligible(st, ctx, i)) continue
    const pool = st.custom[ctx.members[i].charId]
    const u = st.units[i]
    pool.abducted = { owner, tomb: slot, remaining: Math.max(0, u.nextAv - st.av) * u.spdCur }
    pool.hpRatio = 1 / combatStats(st, ctx, i).hp
    if (pool.threats) delete pool.threats.gepardSign
    for (const timer of st.timers) {
      if (!attached(st, timer, i)) continue
      timer.dormant = Math.max(0, timer.nextAv - st.av) * timer.spd
      timer.nextAv = Number.MAX_SAFE_INTEGER
    }
    incoming.push({ slot, position: ctx.enemyCount + incoming.length, delay })
  }
  if (ctx.members.every((m) => st.custom[m.charId].abducted)) st.shared.dreamWipe = true
  return incoming
}

// Death_Control_Modifier.OnDestroy. Unlock before restoring the gauge.
// This heal is supplied by the encounter, never by an allied healer.
function awaken(st, ctx, m, gainEnergy, combatStats, specialResources) {
  const { idx: i, charId } = m
  const pool = st.custom[charId]
  const u = st.units[i]
  // If Phainon rescued this ally while transformed, the Territory
  // continues to own both clocks. Thaw them only when his timer exits.
  const host = st.shared.territory != null && st.custom[ctx.members[st.shared.territory].charId]
  const wait = pool.abducted.remaining / u.spdCur
  if (host?.clocks) host.clocks[i] = wait
  else u.nextAv = st.av + wait
  delete pool.abducted
  for (const timer of st.timers) {
    if (timer.dormant == null || !attached(st, timer, i)) continue
    if (host?.frozen?.[timer.id] != null) host.frozen[timer.id] = timer.dormant / timer.spd
    else timer.nextAv = st.av + timer.dormant / timer.spd
    delete timer.dormant
  }
  const credited = specialResources.has(charId) || !m.energyMax ? 0 : gainEnergy(st, ctx, i, energy)
  const actual = Math.max(0, Math.min(heal, (pool.hpLimit ?? 1) - pool.hpRatio))
  pool.hpRatio += actual
  if (actual > 0) delete pool.cocoon
  ;(st.shared.awakened ??= []).push(i)
  return { charId, energy: credited, healing: actual * combatStats(st, ctx, i).hp }
}

export function tombLoss(st, ctx, gainEnergy, combatStats, specialResources) {
  const gone = new Set()
  for (const p of st.shared.defeated ?? []) {
    const cfg = ctx.foes[p].cfg
    const en = targetAt(st, p)
    // Invasion is a continuation of the final bar. The phase change
    // before it and the actual killing blow both free all prisoners.
    if (cfg.gluttony && !en.extraHP && (!cfg.nextPhase || en.phase === 2)) continue
    if (cfg.attackId === death || cfg.attackId === tomb) gone.add(st.field.slots[p])
  }
  if (!gone.size) return
  for (const m of ctx.members) {
    const locked = st.custom[m.charId].abducted
    if (locked?.tomb == null || (!gone.has(locked.tomb) && !gone.has(locked.owner))) continue
    const receipt = awaken(st, ctx, m, gainEnergy, combatStats, specialResources)
    if (gone.has(locked.tomb)) {
      const q = st.field.slots.indexOf(locked.tomb)
      targetAt(st, q).defeat.awakened = receipt
    } else {
      ;(st.shared.departures ??= []).push(locked.tomb)
    }
  }
}

// OnBeforeBeingAttacked increments a counter, the first actual hit
// consumes it. Subsequent hits, Super Break and riders cannot each remove
// another bar. ElementDamage on a real break and DoT ticks bypass the
// counter. Store the bit mask outside the serialized combat log.
const touched = new WeakMap()
function segment(st, ctx, p, type, hit, entry) {
  const hp = ctx.foes[p].cfg.maxHp / segments
  if (type === 'echo' || type === 'dot' || (type === 'break' && hit?.initialBreak != null)) return hp
  if (type === 'superBreak' || type === 'additional' || type === 'true' || hit?.additional || hit?.trigger)
    return 0
  const action = entry ?? st._source
  if (!action) return hp
  const mask = touched.get(action) ?? 0
  const bit = 1 << p
  if (mask & bit) return 0
  touched.set(action, mask | bit)
  return hp
}

export function tombDamage(st, ctx, type, dmg, hit, result, entry) {
  if (!(dmg > 0)) return dmg
  const positions = result?.positions
  const focus = result?.position ?? hit?.position ?? 0
  const isTomb = (p) => ctx.foes[p].cfg.attackId === tomb
  if (positions ? !positions.some(isTomb) : !isTomb(focus)) return dmg
  const amount = (p) => segment(st, ctx, p, type, hit, entry)
  let total
  if (positions) {
    // In a mean Echo volley each individual hit has probability 1/N
    // of selecting this tomb. Seeded trials supply one concrete position.
    const weight = type === 'echo' ? 1 / positions.length : 1
    const parts = positions.map((p, j) => {
      const share = dmg * result.portions[j]
      return share > 0 && isTomb(p) ? amount(p) * weight : share
    })
    total = parts.reduce((a, b) => a + b, 0)
    result.portions = total ? parts.map((v) => v / total) : parts
  } else total = amount(focus)
  if (result) {
    if (result.total != null) result.total = total
    if (result.per != null) result.per = total / (result.targets || 1)
    // The ordinary DEF/crit formula no longer describes the mixed hit.
    delete result.factors
  }
  return total
}
