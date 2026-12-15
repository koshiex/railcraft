// A finite encounter keeps public identities stable (including duplicate
// enemies). Skills work in a compact, centred formation of living enemies.
// The mapping is immutable for each formation and can be shared by clones.
import { divisionOrder } from './joy.js'
import { arrival, newSides, formation, targetAt } from './targets.js'
import { escortPool, summonPlan } from '../../shared/summons.js'
import { enterTarget, hpLost, copyLimit, loseEnemyHP } from './enemy-health.js'
import { legionCopy, legionPlan } from '../../shared/legion.js'
import { cycleEnd, transitionAt } from '../../shared/objective.js'
import { echo } from './turbulence.js'
import { foeSchema } from '../../shared/schema.js'

const ownFields = Object.keys(foeSchema.shape)

export function reserveSummons(ctx, describe) {
  const extra = escortPool(
    ctx.enemyCfg,
    ctx.allFoes.map((f) => f.cfg),
  )
  reserveBoss(ctx, describe)
  if (!extra.length) return
  ctx.escorts = {}
  for (const cfg of extra) {
    const slots = (ctx.escorts[cfg.escortOf] ??= [])
    slots.push(ctx.allFoes.length)
    ctx.allFoes = ctx.allFoes.concat(describe({ ...cfg, toughness: cfg.toughness * 3 }))
  }
}
function reserveBoss(ctx, describe) {
  const adds = summonPlan(ctx.enemyCfg)
  if (adds) {
    ctx.summons = adds
    ctx.allFoes = ctx.allFoes.concat(
      adds.pool.map((cfg) => describe({ ...cfg, toughness: cfg.toughness * 3 })),
    )
    return
  }
  const plan = legionPlan(ctx.enemyCfg, ctx.cfg.team.length)
  if (!plan) return
  const group = (phase) =>
    plan.owners.map((i) => {
      const cfg = legionCopy(i, phase)
      return describe({ ...cfg, toughness: cfg.toughness * 3 })
    })
  ctx.legion = { ...plan, second: group(2) }
  ctx.allFoes = ctx.allFoes.concat(group(1))
}

// These kits compile hit lists at party creation. Build each legal shorter
// list from the same source, so no cast can address a vanished neighbour.
const perCount = {
  1014: 'enhancedBasic',
  1401: 'enhancedSkill',
  1405: 'skill',
  1505: 'ult',
  1508: 'ult',
  8001: 'ult',
  8002: 'ult',
}
export function prepareVariants(ctx, resolve) {
  for (const m of ctx.members) {
    const slot = perCount[m.charId]
    if (!slot) continue
    m.formations = {}
    const max = Math.max(
      ctx.enemyCount,
      ctx.enemyCfg.nextWave?.foes.length ?? 0,
      ctx.summons || ctx.escorts ? 5 : 1 + (ctx.legion?.slots.length ?? 0),
    )
    for (let n = 1; n <= max; n++) {
      if (n === ctx.enemyCount) continue
      const source = structuredClone(ctx.data.characters[m.charId])
      const member = { ...ctx.cfg.team[m.idx] }
      const ch = m.override.patchKit(source, member, { ...ctx, enemyCount: n }) ?? source
      const skill = ch.skills.find((s) => s.slot === slot)
      m.formations[n] = { ch, skills: { ...m.skills, [slot]: resolve(ch, member, skill) } }
    }
  }
}

// The context supplied by the solver is shared by every search branch.
// Bind a writable view for the current transition only. No context, hook
// or circular reference is stored on a branch.
export function combatView(st, ctx) {
  if (!ctx.enemyCfg.defeatAll || ctx.branch === st) return ctx
  const root = ctx.root ?? ctx
  const view = { ...root, root, branch: st }
  if (st.field?.slots.length) install(view, st.field.slots)
  return view
}
// On a new wave the old, defeated targets are still on the branch while
// its next formation is being prepared. Never inherit their HP overrides.
export function refreshHP(st, ctx) {
  st.field ??= { slots: ctx.root.foes.map((_, i) => i), retired: ctx.root.allFoes.map(() => null) }
  install(ctx, st.field.slots)
}
function install(ctx, slots, arriving = false, previousPositions) {
  const { root } = ctx
  ctx.enemyCount = slots.length
  ctx.members = root.members.map((m) =>
    m.formations?.[slots.length] ? { ...m, ...m.formations[slots.length] } : m,
  )
  const plan = root.legion
  ctx.foes = slots.map((n, p) => {
    const foe =
      plan && plan.slots.includes(n) && ctx.branch.enemy.phase === 2
        ? plan.second[n - plan.body - 1]
        : root.allFoes[n]
    const hp = !arriving && foe.cfg.gluttony && targetAt(ctx.branch, previousPositions?.[p] ?? p)?.extraHP
    return hp ? { ...foe, cfg: { ...foe.cfg, maxHp: hp } } : foe
  })
  const first = ctx.foes[0]
  ctx.enemyCfg = { ...root.enemyCfg, count: slots.length, sides: ctx.foes.slice(1).map((t) => t.cfg) }
  for (const k of ownFields) ctx.enemyCfg[k] = first.cfg[k]
  if (ctx.branch.transition) {
    const mode = root.enemyCfg.nextWave.mode
    Object.assign(ctx.enemyCfg, { mode, allowBreak: mode === 'normal', alwaysBroken: mode === 'broken' })
    ctx.totalAV = cycleEnd(root.battle.cycles - 1, ctx.branch.transition)
  }
  ctx.enemyLevel = first.level
  ctx.enemySpd = first.spd
  ctx.enemyWeak = first.weak
  ctx.enemyToughness = first.toughness
  ctx.totalToughness = first.total
  if (root.echo) ctx.echo = echo(ctx)
}

function layout(slots, defeated) {
  // Remove only the defeated units. Of the two legal central positions
  // prefer the old focus, then the smallest previous slot. Reflect the
  // entire line if needed so the old left/right neighbour stays adjacent.
  const line = formation(slots.length).filter((p) => !defeated.includes(p))
  const mid = Math.floor(line.length / 2)
  if (line.length && line.length % 2 === 0 && line[mid - 1] < line[mid]) line.reverse()
  const next = []
  formation(line.length).forEach((p, i) => {
    next[p] = line[i]
  })
  return next
}

// Per-enemy arrays belonging to character mechanics. Per-ally and per-skill
// arrays have independent indices and must never be reordered.
const indexed = {
  1001: ['frozen'],
  1004: ['procs', 'preSlowed'],
  1006: ['bugs'],
  1013: ['triggered'],
  1212: ['frozen'],
  1307: ['arcana'],
  1308: ['dreamTurns', 'knots'],
  1312: ['frozen'],
  1321: ['e1Spent'],
  1401: ['interpretation'],
  1405: ['implants'],
  1410: ['next', 'triggers'],
}
function moveCounters(st, order) {
  for (const [id, c] of Object.entries(st.custom)) {
    for (const key of indexed[id] ?? []) {
      const v = c[key]
      if (Array.isArray(v)) c[key] = order.map((p) => v[p])
      else if (v && typeof v === 'object')
        c[key] = Object.fromEntries(order.flatMap((p, i) => (Object.hasOwn(v, p) ? [[i, v[p]]] : [])))
    }
  }
}

// The copy's own clock is stopped. Damage and break totals span all
// summon groups, while statuses, HP and marks always start fresh.
export function summonCopies(st, ctx) {
  const plan = ctx.legion
  const phase = st.enemy.phase ?? 1
  st.field = { slots: [plan.body, ...plan.slots], retired: st.field.retired }
  install(ctx, st.field.slots)
  const sides = newSides(ctx, st.av)
  st.enemy.sides = sides
  const summons = []
  for (const [j, en] of sides.entries()) {
    const position = plan.slots[j]
    const prev = st.field.retired[position]
    const { maxHp, copyOf } = ctx.foes[en.position].cfg
    Object.assign(en, {
      copy: true,
      phase,
      nextAv: Number.MAX_SAFE_INTEGER,
      damage: prev.damage,
      healed: prev.healed,
      offset: prev.damage,
      tracked: prev.damage,
      breaks: prev.breaks,
      effective: prev.effective ?? 0,
      defeats: prev.defeats ?? 0,
      allEntries: prev.allEntries ?? 0,
      spawnHP: (prev.spawnHP ?? 0) + maxHp,
      dismissedHP: prev.dismissedHP ?? 0,
    })
    enterTarget(en, ctx, en.position)
    copyLimit(st, ctx, en.position)
    summons.push({ position, owner: ctx.members[copyOf].charId, hp: maxHp })
  }
  for (const [id, c] of Object.entries(st.custom)) {
    for (const key of indexed[id] ?? []) {
      if (!Array.isArray(c[key])) continue
      c[key] = [c[key][0], ...sides.map(() => (key === 'implants' ? {} : 0))]
    }
  }
  return summons
}

// Positions refer to the *new* formation. Build all incoming creatures
// together. No observer sees a partially filled formation. The retired
// records belong to a past snapshot and are never mutated here.
export function arriveFollowers(st, ctx, incoming) {
  const { slots, retired } = st.field
  const order = slots.map((_, i) => i)
  const next = slots.slice()
  const sorted = incoming.toSorted((a, b) => a.position - b.position)
  for (const [i, { slot, position }] of sorted.entries()) {
    order.splice(position, 0, slots.length + i)
    next.splice(position, 0, slot)
  }
  st.field = { slots: next, retired }
  install(ctx, next, false, order)
  const fresh = newSides(ctx, st.av)
  for (const { slot, position, delay = 1 } of sorted) {
    const prev = retired[slot]
    const en = fresh[position - 1]
    const cfg = ctx.foes[position].cfg
    Object.assign(en, {
      minion: cfg.minion,
      nextAv: cfg.reactive ? Number.MAX_SAFE_INTEGER : st.av + (10000 * delay) / cfg.spd,
      damage: prev.damage,
      healed: prev.healed,
      offset: prev.damage,
      tracked: prev.damage,
      breaks: prev.breaks,
      effective: prev.effective ?? 0,
      defeats: prev.defeats ?? 0,
      allEntries: prev.allEntries ?? 0,
      allSelfLoss: prev.allSelfLoss ?? 0,
      spawnHP: (prev.spawnHP ?? 0) + cfg.maxHp,
      dismissedHP: prev.dismissedHP ?? 0,
    })
    st.enemy.sides.push(en)
  }
  moveCounters(st, order)
  focus(st, order)
  for (const [id, c] of Object.entries(st.custom)) {
    for (const key of indexed[id] ?? []) {
      if (Array.isArray(c[key]))
        for (const { position } of sorted) c[key][position] = key === 'implants' ? {} : 0
    }
  }
  return incoming.map(({ slot, position, loss = 0, gauge = 0 }) => {
    const en = targetAt(st, position)
    const cfg = ctx.foes[position].cfg
    enterTarget(en, ctx, position)
    if (loss) loseEnemyHP(st, ctx, position, loss)
    en.toughness = Math.max(0, en.toughness - gauge * 3)
    return {
      position: slot,
      name: cfg.name,
      hp: cfg.maxHp,
      paid: Math.round((en.selfLoss ?? 0) * 10) / 10,
      bar: Math.round((en.toughness * 100) / 3) / 100,
    }
  })
}

function moveDots(dots, order) {
  const keep = []
  for (const dot of dots) {
    const old = dot.position ?? dot.hit?.position ?? 0
    const position = order.indexOf(old)
    if (position < 0) continue
    if (old === position) {
      keep.push(dot)
      continue
    }
    // Most damage records encode position in the key. Trend keys
    // identify the wearer, so only the position fields change.
    const d = { ...dot, position }
    if (dot.key.startsWith('break:')) d.key = 'break:' + dot.hit.element + (position ? ':' + position : '')
    else if (dot.key.startsWith('jq:burn:')) {
      d.key = 'jq:burn:' + position
      d.hitIdx = position
    } else if (dot.hit?.dotKey && !dot.key.startsWith('lc:trend:')) {
      const parts = dot.key.split(':')
      parts[2] = String(position)
      d.key = parts.join(':')
    }
    if (dot.hit) d.hit = { ...dot.hit, position, dotKey: d.key }
    keep.push(d)
  }
  return keep
}

const extras = ['exo', 'breakControl', 'skipFrozenTurn', 'skipControlledTurn']
function focus(st, order) {
  const old = st.enemy
  const living = order.map((p) => targetAt(st, p))
  const next = living[0]
  const dots = moveDots(old.dots, order)
  delete old.sides
  delete old.dots
  // The main target keeps a small amount of control state in st.shared.
  // Side targets have it directly on the enemy record.
  if (next !== old) {
    // Untargeted fields are stored on the current primary, even though
    // their lifetime belongs to the caster rather than that enemy.
    next.debuffs.push(
      ...old.debuffs.filter((b) => b.persist && !b.local && !next.debuffs.some((t) => t.key === b.key)),
    )
    for (const k of extras) {
      if (st.shared[k] != null) old[k] = st.shared[k]
      if (next[k] != null) st.shared[k] = next[k]
      else delete st.shared[k]
      delete next[k]
    }
  }
  st.enemy = next
  delete next.position
  next.sides = living.slice(1)
  next.dots = dots
  living.forEach((en, i) => {
    if (i) en.position = i
    const owner = i ? en : st.shared
    const c = owner.breakControl
    if (c) owner.breakControl = { ...c, hit: { ...c.hit, position: i } }
  })
}

// Materialize before refocusing. Using a single permutation preserves
// DoT ownership, auras and character counters, including a full wipe.
function replaceWithForms(st, ctx, slots, retired, defeated, change) {
  const { incoming, arrivals } = change
  const order = divisionOrder(slots.length, defeated, incoming)
  const all = slots.concat(incoming.map((x) => x.slot))
  st.field = { retired, slots: order.map((i) => all[i]) }
  install(ctx, st.field.slots, false, order)
  for (const { slot, position, delay, bar } of incoming) {
    const foe = ctx.allFoes[slot]
    const hp = foe.cfg.maxHp
    const en = {
      ...arrival(foe, st.av),
      position,
      turns: 0,
      broken: false,
      debuffs: [],
      triggers: [],
      toughness: foe.total * bar,
      damage: 0,
      breaks: 0,
      exo: 0,
      minion: 'joy',
      spawnHP: hp,
      dismissedHP: 0,
      nextAv: st.av + (delay * 10000) / foe.spd,
    }
    enterTarget(en, ctx, position)
    st.enemy.sides.push(en)
  }
  moveCounters(st, order)
  focus(st, order)
  for (const { slot, position } of incoming) {
    const en = targetAt(st, position)
    const cfg = ctx.foes[position].cfg
    const paid = loseEnemyHP(st, ctx, position, 1 - cfg.fraction)
    // The difference between current and max HP on spawn does not
    // represent progress made by the party.
    en.spawnLoss = paid
    arrivals.push({
      position: slot,
      name: cfg.name,
      hp: cfg.maxHp,
      paid: Math.round(paid * 10) / 10,
      bar: Math.round((en.toughness * 100) / 3) / 100,
    })
    for (const [id, c] of Object.entries(st.custom))
      for (const key of indexed[id] ?? [])
        if (Array.isArray(c[key])) c[key][position] = key === 'implants' ? {} : 0
  }
  return order[0] !== 0
}

export function eliminate(st, ctx, defeated, keepCopyLinks = false, division) {
  let victories = 0
  const original = ctx.root.foes
  const slots = st.field?.slots ?? original.map((_, i) => i)
  const retired = st.field?.retired.slice() ?? Array(original.length).fill(null)
  for (const p of defeated) {
    const en = targetAt(st, p)
    const { damage, breaks, effective, debt, allEntries, allSelfLoss, phase } = en
    retired[slots[p]] = {
      damage,
      breaks,
      ...(en.spawnLoss != null ? { spawnLoss: en.spawnLoss } : {}),
      ...(en.sharedWith != null ? { sharedWith: en.sharedWith } : {}),
      effective,
      debt,
      allEntries,
      allSelfLoss,
      healed: en.healed,
      phase,
      extraHP: en.extraHP,
      suppressed: en.suppressed,
      defeats: (en.defeats ?? 0) + Number(!!en.defeat),
      ...(en.copy || en.minion
        ? {
            ...(en.copy ? { copy: true } : { minion: en.minion }),
            spawnHP: en.spawnHP,
            dismissed: !en.defeat,
            dismissedHP:
              en.dismissedHP +
              (en.defeat || en.sharedWith != null ? 0 : Math.max(0, ctx.foes[p].cfg.maxHp - hpLost(en))),
          }
        : {}),
      eliminated: true,
    }
    if (en.copy) {
      if (!keepCopyLinks) copyLimit(st, ctx, p, true)
    } else if (!en.minion) victories++
  }
  st.shared.defeats = (st.shared.defeats ?? 0) + victories
  if (division) return replaceWithForms(st, ctx, slots, retired, defeated, division)
  // The central body keeps its place while its summons disappear.
  const order =
    st.shared.restoreVessels?.length || slots[0] === (ctx.legion ?? ctx.summons)?.body
      ? slots.map((_, p) => p).filter((p) => !defeated.includes(p))
      : layout(slots, defeated)
  // Avoid promoting a passive escort over an enemy that can still act.
  if (order.length && ctx.foes[order[0]].cfg.escortOf != null) {
    const pick = order.findIndex((p) => ctx.foes[p].cfg.escortOf == null)
    if (pick > 0) [order[0], order[pick]] = [order[pick], order[0]]
  }
  st.field = { slots: order.map((p) => slots[p]), retired }
  if (!order.length) {
    if (!ctx.root.enemyCfg.nextWave || st.transition) st.reachedAt = st.av
    return
  }
  moveCounters(st, order)
  focus(st, order)
  install(ctx, st.field.slots)
  return order[0] !== 0
}

export function encounterTargets(st) {
  if (!st.field) return [st.enemy, ...st.enemy.sides]
  const targets = st.field.retired.slice()
  st.field.slots.forEach((id, p) => {
    targets[id] = targetAt(st, p)
  })
  return targets
}

// Copy the receipt, not the active event used by subsequent reactions.
export function originalPositions(st, ctx, e) {
  const slots = st.field?.slots ?? ctx.root.foes.map((_, i) => i)
  if (!slots.length) return e
  const mapped = (p = 0) => slots[p]
  const expand = (values, empty = 0) => {
    const result = Array(ctx.root.allFoes.length).fill(empty)
    slots.forEach((id, p) => {
      if (!e.defeat || (!targetAt(st, p).defeat && !e.leaving?.includes(id))) result[id] = values[p]
    })
    return result
  }
  const entry = {
    ...e,
    focus: mapped(e.focus),
    ...(ctx.root.enemyCfg.nextWave ? { wave: st.transition ? 2 : 1 } : {}),
  }
  if (e.position != null || e.action === 'enemy') entry.position = mapped(e.position)
  entry.targetBars = expand(e.targetBars ?? [e.toughness])
  entry.toughness = entry.targetBars[0]
  if (e.exo != null) {
    entry.targetExo = expand(e.targetExo ?? [e.exo])
    entry.exo = entry.targetExo[0]
  }
  if (e.warArmor) {
    entry.warArmor = expand(e.warArmor, null)
    entry.maxArmor = expand(e.maxArmor, null)
  }
  if (e.shattered) entry.shattered = e.shattered.map(mapped)
  if (e.armorLoss) entry.armorLoss = e.armorLoss.map((t) => ({ ...t, position: mapped(t.position) }))
  if (e.checks)
    entry.checks = e.checks.map((c) => (c.position == null ? c : { ...c, position: mapped(c.position) }))
  entry.hits = e.hits.map((h) =>
    h.positions ? { ...h, positions: h.positions.map(mapped) } : { ...h, position: mapped(h.position) },
  )
  return entry
}

export function spawnFormation(ctx, now) {
  const enemy = {
    sides: newSides(ctx, now),
    damage: 0,
    ...arrival(ctx.foes[0], now),
    toughness: ctx.totalToughness,
    broken: false,
    turns: 0,
    inTurn: false,
    debuffs: [],
    dots: [],
    breaks: 0,
    triggers: [],
  }
  if (ctx.debt) {
    enterTarget(enemy, ctx, 0)
    for (const en of enemy.sides) enterTarget(en, ctx, en.position)
  }
  return enemy
}

// Only called by advance, after the last action and its turn have resolved.
// Keep the combat clock monotonic so saved timelines and replays are ordered.
export function startNextWave(st, ctx) {
  const first = ctx.root.enemyCount
  const transition = transitionAt(st.av, atVolley(st, st.av))
  if (transition.spent >= ctx.battle.cycles) return false
  st.transition = transition
  st.field = {
    slots: ctx.root.enemyCfg.nextWave.foes.map((_, p) => first + p),
    retired: st.field.retired,
  }
  install(ctx, st.field.slots, true)
  const fields = st.enemy.debuffs.filter((b) => b.persist && !b.local)
  st.enemy = spawnFormation(ctx, st.av)
  st.enemy.debuffs.push(...fields)
  // Acheron explicitly transfers her Knots. All other target counters start
  // empty before the normal entry listeners populate each new slot.
  for (const [id, c] of Object.entries(st.custom)) {
    for (const key of indexed[id] ?? []) {
      if (key === 'knots' || c[key] == null) continue
      if (key === 'implants') c[key] = Array.from({ length: ctx.enemyCount }, () => ({}))
      else if (key === 'dreamTurns') c[key] = []
      else c[key] = Array.isArray(c[key]) ? Array(ctx.enemyCount).fill(0) : {}
    }
  }
  for (const key of [...extras, 'lastEnemyWindow', 'lastUltIndex', 'resurgences', 'resurging', 'closingTurn'])
    delete st.shared[key]
  if (st.shared.exoMax) st.shared.exo = 0
  if (st.echo) {
    st.echo.nextAv = st.av + ctx.battle.firstCycleAV
    delete st.echo.lastVolley
  }
  // A unit in Concerto or a teammate frozen during Khaslana's territory
  // is still absent. Restart only clocks that were actually running.
  for (const u of st.units) {
    if (u.nextAv < 1e12) u.nextAv = st.av + 10000 / u.spdCur
    u.waveTurn = u.turns + 1
    u.inTurn = false
    u.pendingAdvance = 0
    delete u.custom.extraTurn
  }
  st.timers = st.timers.filter((t) => !t.data?.continuation)
  for (const t of st.timers) if (t.nextAv < 1e12 && !t.data?.keepClock) t.nextAv = st.av + 10000 / t.spd
  return true
}
export function atVolley(st, av) {
  return av != null && st.echo?.lastVolley != null && Math.abs(st.echo.lastVolley - av) < 1e-9
}
