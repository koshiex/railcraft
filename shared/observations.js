import { z } from 'zod'
import { spirits } from './spirits.js'
import { reportFoes } from './legion.js'
import { parse, profileSchema, validateProfile } from './schema.js'

// A reading always identifies the source event. Timeline indices alone
// change when unrelated effects are added to the simulation.
const id = z.string().min(1).max(64)
const hero = z
  .string()
  .regex(/^\d{4}$/)
  .nullable()
// The complete set validates the dynamic upper bound for the selected wave.
const position = z.int().nonnegative()
const recovery = z.strictObject({
  index: position,
  source: hero.unwrap(),
  target: hero.unwrap(),
  memo: z.boolean(),
})
export const healingFields = /** @type {const} */ (['healing', 'restored', 'hpBefore', 'hpAfter', 'maxHp'])
export const incomingFields = /** @type {const} */ ([
  'beforeHit',
  'afterHit',
  'received',
  'shieldLoss',
  'energyBefore',
  'energyAfter',
  'energyAfterReactions',
  'hitCredit',
  'hitOverflow',
])
const victim = z.strictObject({
  index: position,
  charId: z.string().regex(/^\d{4,5}$/),
  owner: hero,
  indirect: z.boolean(),
  attackId: position.nullable(),
  move: position.nullable(),
  source: id,
})
const healingKeys = {
  healing: 'healing',
  restored: 'restored',
  hpBefore: 'before',
  hpAfter: 'after',
  maxHp: 'max',
}
const number = z.number().finite().nonnegative()
const component = z.strictObject({
  index: z.int().nonnegative(),
  charId: hero,
  type: id,
  element: id.nullable(),
  memo: z.boolean(),
  rolls: number.nullable(),
})
const anchor = z
  .strictObject({
    action: id,
    wave: z.union([z.literal(1), z.literal(2)]).optional(),
    charId: hero,
    skillId: id.nullable(),
    position: position.nullable(),
    occurrence: z.int().positive(),
    av: number,
    field: z.enum([
      'damage',
      'hit',
      'sp',
      'energy',
      'toughness',
      'av',
      'punchline',
      'memCharge',
      'stageCharge',
      ...healingFields,
      ...incomingFields,
    ]),
    target: position.optional(),
    hit: component.optional(),
    heal: recovery.optional(),
    incoming: victim.optional(),
  })
  .refine(
    (x) =>
      (x.field === 'hit') === !!x.hit &&
      Object.hasOwn(healingKeys, x.field) === !!x.heal &&
      incomingFields.some((k) => k === x.field) === !!x.incoming &&
      (x.target == null || ['damage', 'toughness', 'hit'].includes(x.field)),
  )
export const readingSchema = z.strictObject({
  at: anchor,
  observed: number,
  tolerance: number,
  note: z.string().max(240).optional(),
})
export const setSchema = z
  .strictObject({
    kind: z.literal('railcraft-observations'),
    version: z.literal(1),
    model: id,
    profile: profileSchema,
    attempt: z
      .strictObject({ seed: z.int().min(0).max(4294967295), index: z.int().min(0).max(511) })
      .optional(),
    readings: z.array(readingSchema).min(1),
  })
  .refine(
    ({ profile: { enemy, team }, readings }) => {
      if (!team.length || team.length > 4 || (enemy.nextWave && !enemy.nextWave.foes.length)) return false
      const foes = reportFoes({ enemy, team })
      return readings.every(({ at }) => {
        if (!!enemy.nextWave !== !!at.wave) return false
        if (at.heal && ![at.heal.source, at.heal.target].every((id) => team.some((m) => m.charId === id)))
          return false
        if (at.incoming) {
          const { charId, owner } = at.incoming
          if (!team.some((m) => m.charId === (owner ?? charId))) return false
          if (owner && spirits[owner]?.id !== charId) return false
        }
        return [at.position, at.target].every((i) => {
          if (i == null) return true
          if (!foes[i]) return false
          return at.wave == null || ((foes[i].escortOf ?? i) < enemy.count ? 1 : 2) === at.wave
        })
      })
    },
    { message: 'Цель замера должна быть в выбранной волне.' },
  )

export function readSet(data, catalog) {
  const checked = parse(setSchema, data)
  return { ...checked, profile: validateProfile(checked.profile, catalog) }
}
export function observationSet(report, profile, readings) {
  const { index, seed } = report.search
  return parse(setSchema, {
    kind: 'railcraft-observations',
    version: 1,
    model: report.model,
    profile,
    ...(index != null ? { attempt: { seed, index } } : {}),
    readings,
  })
}

function signature(e) {
  return {
    action: e.action,
    ...(e.wave ? { wave: e.wave } : {}),
    charId: e.charId,
    skillId: e.skillId ?? null,
    position: e.position ?? null,
  }
}
function victimKey(e, index) {
  const h = e.incoming[index]
  return {
    index,
    charId: h.charId,
    owner: h.owner ?? null,
    indirect: !!h.indirect,
    move: e.enemyMove?.id ?? null,
    attackId: e.enemyMove?.attackId ?? null,
    source: e.enemyMove
      ? 'plan'
      : e.nikador
        ? 'nikador-' + e.nikador
        : e.hearse
          ? 'hearse'
          : e.swarm
            ? 'swarm-' + e.swarm.skill
            : e.sam
              ? 'sam-' + (e.sam.skills ?? []).join('-')
              : 'manual',
  }
}
export function incomingValue(h, field) {
  if (!h) return null
  switch (field) {
    case 'beforeHit':
      return h.maxHp == null ? null : h.maxHp * h.hpBefore
    case 'afterHit':
      return h.maxHp == null ? null : h.maxHp * h.hpAfter
    case 'received':
      return h.damage?.taken ?? null
    case 'shieldLoss':
      return h.damage?.absorbed ?? null
    case 'hitCredit':
      return h.regeneration?.credited ?? null
    case 'hitOverflow':
      return h.regeneration?.overflow ?? null
    default:
      return h[field] ?? null
  }
}
function healKey(h, index) {
  return { index, source: h.source, target: h.target, memo: !!h.memo }
}
function hitKey(h, index) {
  return {
    index,
    charId: h.charId,
    type: h.type,
    element: h.element ?? null,
    memo: !!h.memo,
    rolls: h.factors?.rolls ?? null,
  }
}
function same(a, b) {
  return Object.keys(a).every((k) => a[k] === b[k])
}
/** @param {{field:string,target?:number,hit?:number,heal?:number,incoming?:number}} which */
export function capture(report, index, which) {
  const { field, target, hit, heal, incoming } = which
  const e = report.timeline[index]
  if (!e || (field === 'hit' && !e.hits[hit])) throw new Error('Выберите действие и часть урона.')
  if (heal != null && !e.heals?.[heal]) throw new Error('Выберите строку лечения в действии.')
  if (incoming != null && incomingValue(e.incoming?.[incoming], field) == null)
    throw new Error('Выберите доступное значение входящего удара.')
  const key = signature(e)
  let occurrence = 1
  for (let i = 0; i < index; i++) {
    if (same(key, signature(report.timeline[i]))) occurrence++
  }
  return parse(anchor, {
    ...key,
    av: e.av,
    occurrence,
    field,
    ...(target != null ? { target } : {}),
    ...(hit != null ? { hit: hitKey(e.hits[hit], hit) } : {}),
    ...(incoming != null ? { incoming: victimKey(e, incoming) } : {}),
    ...(heal != null ? { heal: healKey(e.heals[heal], heal) } : {}),
  })
}

function measure(e, at) {
  const { field, target } = at
  if (target != null && target >= (e.targetDamage?.length ?? 1)) return null
  if (at.incoming) return incomingValue(e.incoming?.[at.incoming.index], field)
  if (at.heal) return e.heals?.[at.heal.index]?.[healingKeys[field]] ?? null
  if (field === 'hit') {
    const h = e.hits[at.hit.index]
    if (!h) return null
    if (target == null) return h.damage
    const k = (h.positions ?? [0]).indexOf(target)
    if (k === -1) return 0
    const share = h.shares?.[k] ?? ((h.positions?.length ?? 1) === 1 ? 1 : null)
    return share == null ? null : h.damage * share
  }
  if (target != null && field === 'damage') return e.targetDamage?.[target] ?? e.damage
  if (target != null && field === 'toughness') return e.targetBars?.[target] ?? e.toughness
  return e[field] ?? null
}

/** @param {Array<import('zod').infer<typeof readingSchema>>} readings */
export function compareReadings(report, readings) {
  const events = new Map()
  for (const [index, e] of report.timeline.entries()) {
    const key = JSON.stringify(signature(e))
    if (!events.has(key)) events.set(key, [])
    events.get(key).push(index)
  }
  return readings.map(({ at, observed, tolerance }) => {
    const index = events.get(JSON.stringify(signature(at)))?.[at.occurrence - 1]
    const event = report.timeline[index]
    const value = event && measure(event, at)
    if (value == null)
      return { status: 'missing', value: null, delta: null, relative: null, index: index ?? null }
    if (
      (at.field !== 'av' && event.av !== at.av) ||
      (at.hit && !same(at.hit, hitKey(event.hits[at.hit.index], at.hit.index))) ||
      (at.incoming && !same(at.incoming, victimKey(event, at.incoming.index))) ||
      (at.heal && !same(at.heal, healKey(event.heals[at.heal.index], at.heal.index)))
    ) {
      return { status: 'changed', value: null, delta: null, relative: null, index }
    }
    const delta = value - observed
    return {
      status: Math.abs(delta) <= tolerance ? 'pass' : 'fail',
      value,
      delta,
      relative: observed ? delta / observed : null,
      index,
    }
  })
}
