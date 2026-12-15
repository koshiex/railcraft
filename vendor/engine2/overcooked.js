// Monster_W3_Dinosaur_00, regular 3003010. Config 957e082, Ability
// lines 6013–7562 (two listeners), 7574–7858 (Weakness Break).
// A basic, skill, or follow-up contributes one stack irrespective of hit
// count. Each actual DoT application of damage is a separate callback.
import { skillInfo } from '../../shared/attacks.js'
import { deductEnemyHP } from './enemy-health.js'
import { frozenAt } from './equipment.js'
import { hitPositions, targetAt } from './targets.js'

const charge = 300301003
const discharge = 300301004
const explosion = 300301005
const [initialThreshold] = skillInfo(300301006).params
const [hotThreshold, selfRatio, splashRatio, shred] = skillInfo(explosion).params
const [, chance, amount, turns] = skillInfo(300301007).params

function addHeat(st, ctx, p) {
  if (ctx.foes[p]?.cfg.attackId !== 3003010) return
  const en = targetAt(st, p)
  if (en.defeat || en.ovenReady || (en.broken && !en.ovenCharging)) return
  const limit = en.ovenCharging ? hotThreshold : initialThreshold
  en.ovenHeat = Math.min(limit, (en.ovenHeat ?? 0) + 1)
  if (en.ovenHeat === limit) en.ovenReady = en.ovenCharging ? explosion : charge
}

export function onOvenHit(st, ctx, entry) {
  const direct = []
  for (const h of entry.hits) {
    if (h.uncertainTarget || !(h.dmg > 0)) continue
    if (h.type === 'dot') {
      if (h.positions) {
        for (const [j, p] of h.positions.entries()) if (h.portions[j] > 0) addHeat(st, ctx, p)
      } else addHeat(st, ctx, h.position ?? entry.position ?? 0)
    } else if (!h.additional) direct.push(h)
  }
  for (const p of hitPositions({ hits: direct }, entry.charId)) addHeat(st, ctx, p)
}

export function breakOven(en) {
  // At five stacks the breaking attack itself can trigger the explosion.
  if (en.ovenCharging && en.ovenHeat >= hotThreshold - 1) return
  delete en.ovenReady
  en.ovenCharging = false
  en.ovenHeat = 0
  en.attackTurn = 0
}

function use(en, id) {
  delete en.ovenReady
  en.ovenCharging = id === charge
  en.ovenHeat = 0
  en.attackTurn = 0
  const stage = id === charge ? 'charge' : id === discharge ? 'discharge' : 'explosion'
  const oven = { stage, heat: 0, charging: en.ovenCharging }
  if (id === discharge)
    return { id, target: 'all', hits: 3, effect: { kind: 'slow', chance, amount, turns }, oven }
  return { id, target: 'prepare', oven }
}

// AIFlag 7 and 6 are the normal-turn forms of the charged inserts when a
// DoT completes the gauge at turn start. AIFlag 8 discharges an expired one.
export function ovenPlan(st, ctx, p, plan) {
  const en = targetAt(st, p)
  if (en.ovenReady) return [use(en, en.ovenReady)]
  if (en.ovenCharging) return [use(en, discharge)]
  return plan
}

export function insertOven(st, ctx) {
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (!en.ovenReady || en.defeat || en.inTurn) continue
    if (en.ovenReady === charge) {
      if (en.broken || frozenAt(st, p)) continue
      // Skill06_Insert sets its own clock. Skill05_Insert does not move it.
      en.nextAv = st.av + (10000 * skillInfo(charge).params[0]) / en.spdCur
    }
    return { p, step: { ...use(en, en.ovenReady), reaction: true } }
  }
}

// Skill05 and Skill05_Insert: AllTeammate, then Caster, Fire, ByMaxHP,
// ByBaseDamage. The caster supplies the same base HP to both packets.
// Damage has no allied source and a surviving caster loses DEF permanently.
export function detonate(st, ctx, p, entry) {
  const en = targetAt(st, p)
  const base = ctx.foes[p].cfg.maxHp
  const loss = (entry.oven.loss = [])
  function pay(q, ratio) {
    const hp = ctx.foes[q].cfg.maxHp
    if (!base || !hp) return
    const amount = deductEnemyHP(st, ctx, q, base * ratio, 'oven')
    if (amount) loss.push({ position: st.field?.slots[q] ?? q, amount })
  }
  for (let q = 0; q < ctx.enemyCount; q++) if (q !== p) pay(q, splashRatio)
  pay(p, selfRatio)
  if (!en.defeat && !en.debuffs.some((b) => b.key === 'oven:def')) {
    st.shared.localModifiers = true
    en.debuffs.push({
      key: 'oven:def',
      label: 'Кухонное происшествие',
      stat: 'defShred',
      value: shred,
      stacks: 1,
      local: true,
    })
  }
}
