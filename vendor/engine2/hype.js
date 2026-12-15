// Rocking Rebel, Monster_W4_Claymore_02_Ability (957e082), skills 03/04/05.
// https://honkai-star-rail.fandom.com/wiki/Rocking_Rebel
import { effectHitRate, skillInfo } from '../../shared/attacks.js'
import { sweep } from '../../shared/moves.js'
import { blast } from './enemy-bursts.js'
import { frozenAt } from './equipment.js'
import { gainJoke } from './overrides/_elation.js'
import { check, effectChance, roll, uniform } from './random.js'
import { targetAt } from './targets.js'

const rebel = 5013010
const [, interrupt, vuln, turns] = skillInfo(501301003).params
const [haste, chance, limit, duration, hasteTurns, , , punchline] = skillInfo(501301005).params
const slot = (st, p) => st.field?.slots[p] ?? p

// OnListenElationTimeStart (3257, 3691). runMoment already captured the
// current Punchline. The contribution belongs to the next Instant.
// Destroying the charge returns AIFlag to 2 (sweep right, Get Hyped).
export function hypeMoment(api, entry) {
  const { state: st, ctx } = api
  for (let p = 0; p < ctx.enemyCount; p++) {
    if (ctx.foes[p].cfg.attackId !== rebel) continue
    const en = targetAt(st, p)
    if (en.defeat) continue
    en.hypeElation = true
    if (!en.charging || en.broken || frozenAt(st, p)) continue
    delete en.charging
    en.attackTurn = 2
    st.shared.localModifiers = true
    const key = 'hype:vuln'
    en.debuffs = en.debuffs.filter((b) => b.key !== key)
    en.debuffs.push({
      key,
      label: 'Сорванная репетиция',
      stat: 'vuln',
      value: vuln,
      local: true,
      passive: true,
      stacks: 1,
      remaining: turns,
      appliedIn: en.inTurn ? en.turns : undefined,
    })
    entry.hype = { kind: 'rehearsal', position: slot(st, p), punchline: interrupt, vuln, turns }
    gainJoke(api, interrupt)
  }
}

// Skill05_Status (2963–3021) picks up to two distinct surviving allies of
// rank <= 3. All four MoC pairings use an elite and optionally its archers.
// Same enemy-to-enemy chance convention as the dragonfish explosion.
function revelry(api, entry, allies, source, bag) {
  const { state: st, ctx } = api
  const selected = (entry.hype.enjoyed = [])
  for (let i = 0; i < limit && allies.length; i++) {
    const at = st.rng && allies.length > 1 ? Math.floor(uniform(st, 'hype:target') * allies.length) : 0
    const [q] = allies.splice(at, 1)
    const target = ctx.foes[q].cfg
    const resist = target.statusRes?.stun ?? target.controlRes ?? 0
    const probability = effectChance(
      chance,
      effectHitRate(source.level, source.attackGroup),
      target.effectRes ?? 0,
      resist,
      bag(st, q).effectResDown ?? 0,
    )
    const pos = slot(st, q)
    if (probability > 0 && check(api, 'Наслаждение · цель ' + (pos + 1), probability, entry)) {
      targetAt(st, q).hypeEnjoy = { source: entry.hype.position }
      selected.push(pos)
    }
  }
}

export function hypeAction(api, p, entry, refresh, bag) {
  const { state: st, ctx } = api
  const en = targetAt(st, p)
  const active = en.hypeElation
  delete en.hypeElation
  const position = slot(st, p)
  const allies = []
  for (let q = 0; q < ctx.enemyCount; q++) if (q !== p && !targetAt(st, q).defeat) allies.push(q)
  if (!active) {
    // Skill05 (2663–2716). The instant action advance is a separate
    // special-mode branch guarded by a custom flag, absent in the Hall.
    entry.hype = {
      kind: 'speed',
      position,
      haste,
      turns: hasteTurns,
      targets: allies.map((q) => slot(st, q)),
    }
    for (const q of allies) {
      targetAt(st, q).hypeHaste = haste
      refresh(st, ctx, q)
    }
    return
  }
  // Skill052 (2831–3050). The caster's Max HP supplies the base damage.
  // These are environmental hits. They do not pay energy to the party.
  const source = ctx.foes[p].cfg
  const impacts = allies.map((q) => blast(st, ctx, source, q, bag(st, q), position, 'hype'))
  entry.hype = { kind: 'elation', position, punchline, impacts, turns: duration }
  revelry(
    api,
    entry,
    allies.filter((q) => !targetAt(st, q).defeat),
    source,
    bag,
  )
  gainJoke(api, punchline)
}

export function expireHype(st, ctx, en, refresh) {
  delete en.hypeHaste
  refresh(st, ctx, en.position ?? 0)
}

// Skill05_Status_Phase1 (3998–4318). Loss of the ally's action and the
// caster's optional reaction are independent. Only the latter is aborted
// if the caster is gone, controlled, broken or already rehearsing.
function available(st, ctx, p) {
  if (ctx.foes[p]?.cfg.attackId !== rebel) return false
  const en = targetAt(st, p)
  return !en.defeat && !en.broken && !en.charging && !frozenAt(st, p)
}

export function enjoyed(st, ctx, p, entry) {
  const en = targetAt(st, p)
  const { source } = en.hypeEnjoy
  delete en.hypeEnjoy
  entry.hype = { kind: 'enjoy', position: slot(st, p), source }
  const owner = st.field?.slots.indexOf(source) ?? source
  if (available(st, ctx, owner)) targetAt(st, owner).hypeSweep = true
  return true
}

export function insertHype(st, ctx) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (!en.hypeSweep) continue
    delete en.hypeSweep
    if (!available(st, ctx, p)) continue
    const left = !st.rng || roll(st, 'hype:sweep', 0.5)
    const side = left ? 'left' : 'right'
    const id = left ? 501301001 : 501301002
    const hype = { kind: 'sweep', position: slot(st, p), side }
    return { p, step: { ...sweep(id, side, skillInfo(id).params[0]), reaction: true, hype } }
  }
}
