import { z } from 'zod'
import { knownAttack } from './attacks.js'
import { affinity } from './affinitive.js'
import { ahaChoices } from './aha.js'
import { coneGrowth, wornCone, inactiveAt, specialTraces } from './progression.js'
import { conditions, maxSteps, validSequence } from './strategy.js'
import { MAINS, SLOTS, SUB_STATS, validateItems } from './inventory.js'

// Disable code generation in the browser under the production CSP.
if (typeof window !== 'undefined') z.config({ jitless: true })

export const ELEMENTS = /** @type {const} */ ([
  'Physical',
  'Fire',
  'Ice',
  'Thunder',
  'Wind',
  'Quantum',
  'Imaginary',
])
const element = z.enum(ELEMENTS)
const number = (min, max) => z.number().finite().min(min).max(max)
const integer = (min, max) => number(min, max).int()
const id = z.string().regex(/^\d{4}$/)
const setId = z.string().regex(/^\d{3}$/)
const main = (slot) =>
  z.string().refine((k) => MAINS[slot].includes(k), 'Эта характеристика недоступна для слота')
const sub = z.string().refine((k) => SUB_STATS.includes(k), 'Неизвестная характеристика')
const coneFields = {
  id: z.string().regex(/^\d{5}$/),
  superimposition: integer(1, 5),
  level: integer(1, 80).optional(),
  ascension: integer(0, 6).optional(),
}
const validGrowth = (l) =>
  l.level === undefined ? l.ascension === undefined : !!coneGrowth(l.level, l.ascension)
const growthError = { message: 'Укажите допустимую пару уровня и возвышения конуса.' }
const item = z.strictObject({
  id: z.string().min(1).max(64),
  slot: z.enum(SLOTS),
  setId,
  rarity: z.literal(5),
  level: integer(0, 15),
  main: z.string().max(40),
  subStats: z.record(sub, number(0, 1000)),
  owner: id.nullable(),
  locked: z.boolean(),
})
const stats = z
  .strictObject({
    hp: number(1, 50000),
    atk: number(1, 20000),
    def: number(1, 20000),
    spd: number(1, 500),
    critRate: number(0, 3),
    critDmg: number(0, 10),
    elementDmg: number(-0.9, 10),
    energyRegen: number(0, 2),
    breakEffect: number(0, 10),
    effectHitRate: number(0, 5),
    effectRes: number(0, 5),
    elation: number(0, 10),
  })
  .partial()
const manual = z.strictObject({
  set4: setId.nullable(),
  set2: setId.nullable(),
  pair: z.tuple([setId, setId]).optional(),
  mainStats: z.strictObject({
    body: main('body'),
    feet: main('feet'),
    sphere: main('sphere'),
    rope: main('rope'),
  }),
  subStats: z
    .record(sub, integer(0, 36))
    .refine((ss) => Object.values(ss).reduce((s, x) => s + x, 0) <= 54, 'Больше 54 усилений реликвий'),
})
const action = z.enum(['A', 'E', 'A+', 'A++', 'A+++'])
const priorityRule = z
  .strictObject({
    when: z.enum(Object.keys(conditions)),
    value: integer(0, 9000),
    action,
  })
  .refine(
    (rule) => rule.value <= conditions[rule.when].max && (rule.when !== 'turn' || rule.value > 0),
    'Неверный порог правила',
  )
export const memberSchema = z
  .strictObject({
    charId: id,
    level: integer(70, 80).optional(),
    eidolon: integer(0, 6),
    affinitive: z.boolean().optional(),
    inactiveTraces: z
      .array(integer(1, 10))
      .max(10)
      .refine((nodes) => new Set(nodes).size === nodes.length, 'Номера следов не должны повторяться.')
      .optional(),
    skillLevels: z.strictObject({
      basic: integer(1, 6),
      skill: integer(1, 10),
      ult: integer(1, 10),
      talent: integer(1, 10),
      memo: integer(1, 6).optional(),
      memoTalent: integer(1, 6).optional(),
      elation: integer(1, 10).optional(),
    }),
    lightcone: z
      .strictObject(coneFields)
      .refine(validGrowth, growthError)
      .transform((l) => wornCone(l))
      .nullable(),
    coneSource: z
      .strictObject({
        ...coneFields,
        owner: id.nullable(),
        locked: z.boolean(),
        ambiguous: z.boolean().optional(),
        copyId: z
          .string()
          .regex(/^[a-zA-Z0-9_-]{1,64}$/)
          .optional(),
      })
      .refine(validGrowth, growthError)
      .optional(),
    relics: z.union([manual, z.strictObject({ items: z.array(item).length(6) })]).nullable(),
    startEnergy: z.number().finite().nonnegative().optional(),
    statOverrides: stats,
    policy: z
      .strictObject({
        mode: z.enum(['auto', 'basicOnly', 'skillFirst', 'sequence', 'priority']),
        ultMode: z.enum(['asap', 'auto', 'off', 'beforeEnemy', 'afterTurn']),
        rules: z.array(priorityRule).min(1).max(8).optional(),
        fallback: action.optional(),
        sequence: z
          .string()
          .min(1)
          .max(maxSteps * 4),
        buffTarget: id.nullable(),
        fuaPerTurn: integer(0, 3).nullable(),
      })
      .refine((p) => p.mode !== 'priority' || !!p.rules?.length, 'Добавьте хотя бы одно правило ротации.'),
  })
  .refine((m) => m.affinitive == null || !!affinity(m.charId), {
    path: ['affinitive'],
    message: 'Судьбоносный Эйдолон для этого героя недоступен.',
  })
  .refine(({ charId, policy }) => validSequence(policy.sequence, charId === '1213'), {
    path: ['policy', 'sequence'],
    message: 'Неверная цепочка действий для этого героя.',
  })
  .refine(
    ({ charId, policy }) =>
      charId === '1213' ||
      !(policy.rules?.some((r) => r.action.includes('+')) || policy.fallback?.includes('+')),
    'Выбор ступени усиления доступен только Пожирателю Луны.',
  )
const foeFields = {
  name: z.string().trim().min(1).max(60),
  level: integer(1, 120),
  spd: number(1, 500),
  initialAVRatio: number(0, 2).optional(),
  protection: z.enum(['praetor', 'titan', 'shell', 'shade', 'embers']).optional(),
  burnImmune: z.boolean().optional(),
  boss: z.boolean().optional(),
  behavior: z.enum(['sam', 'zandar', 'swarm']).optional(),
  nemesis: integer(1, 4).optional(),
  prize: z.literal('fortune').optional(),
  scriptAttack: number(1, 1000000).optional(),
  attackId: integer(1, 999999999).refine(knownAttack, 'Неизвестный сценарий противника.').optional(),
  attackGroup: z.literal('hall').optional(),
  copies: z.boolean().optional(),
  gluttony: z.boolean().optional(),
  nextPhase: z.enum(['dream', 'embers', 'legion']).optional(),
  toughness: number(1, 1000),
  bars: integer(1, 9).optional(),
  elite: z.boolean().optional(),
  maxHp: integer(1, 1e10).optional(),
  weak: z.array(element).max(7),
  res: z.record(element, number(-1, 0.9)),
  effectRes: number(0, 1).optional(),
  controlRes: number(0, 1).optional(),
  statusRes: z
    .strictObject({ freeze: number(0, 1), entanglement: number(0, 1), imprisonment: number(0, 1) })
    .partial()
    .optional(),
}
export const foeSchema = z.strictObject(foeFields)
const incomingAmount = {
  hpLoss: number(0, 1).optional(),
  rawDamage: number(0, 1000000).optional(),
  energy: number(0, 100),
}
function singleAmount(x) {
  return (x.hpLoss == null) !== (x.rawDamage == null)
}
const toughnessMode = z.enum(['normal', 'locked', 'broken'])
export const profileSchema = z.strictObject({
  version: z.literal(1),
  team: z.array(memberSchema).min(1).max(4),
  enemy: z.strictObject({
    ...foeFields,
    count: integer(1, 5),
    turbulence: z.literal('echo').optional(),
    defeatAll: z.boolean().optional(),
    nextWave: z.strictObject({ mode: toughnessMode, foes: z.array(foeSchema).min(1).max(5) }).optional(),
    sides: z.array(foeSchema.nullable()).min(1).max(4).optional(),
    reinforcements: z
      .strictObject({ energy: z.union([z.literal(5), z.literal(10)]), goal: integer(1, 100).default(30) })
      .optional(),
    extraDefShred: number(0, 1),
    extraResShred: number(0, 2),
    extraVuln: number(0, 5),
    attacks: z.enum(['auto', 'off']).optional(),
    incoming: z
      .strictObject({
        target: z.enum(['first', 'all', 'aggro', 'blast']),
        ...incomingAmount,
        adjacent: z.strictObject(incomingAmount).optional(),
      })
      .refine(
        (t) =>
          singleAmount(t) &&
          (!t.adjacent ||
            (singleAmount(t.adjacent) && (t.rawDamage == null) === (t.adjacent.rawDamage == null))),
        'Укажите либо потерю HP, либо урон до защиты в одних единицах для всех целей.',
      )
      .refine(
        (t) => !t.adjacent || t.target === 'blast',
        'Урон по соседям задаётся только для взрывной атаки.',
      )
      .optional(),
    mode: toughnessMode,
  }),
  battle: z.strictObject({
    cycles: integer(1, 10),
    startSP: integer(0, 5),
    startEnergyPct: number(0, 1),
    stopOnLethal: z.boolean().optional(),
    startHpPct: z.array(number(0, 1)).min(1).max(4).optional(),
    targetDamage: integer(1, 1e12).optional(),
  }),
  options: z.strictObject({
    critMode: z.enum(['expected', 'always', 'never']),
    beamWidth: integer(1, 24),
    techniques: z.boolean(),
    aha: z.enum(ahaChoices).optional(),
    castorice: z.boolean().optional(),
    ignoreConditions: z.boolean(),
  }),
})
export class InputError extends Error {}
export function parse(schema, input) {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = issue.path.join('.').slice(0, 120) || 'JSON'
    throw new InputError(
      'Проверьте поле «' +
        field +
        '». ' +
        (issue.message.match(/[а-яА-Я]/) ? issue.message : 'Неверное значение или формат.'),
    )
  }
  return parsed.data
}
export function identity(charId) {
  if (charId.startsWith('80')) return 'trailblazer'
  if (charId === '1224') return '1001'
  return charId
}
// In a lineup sweep an explicit target refers to a position in the party.
// Share this operation with the UI so that applying the winner is reproducible.
export function substitute(profile, slot, member) {
  const previous = profile.team[slot].charId
  const team = profile.team.map((t, i) => {
    if (i === slot) return member
    if (t.policy.buffTarget !== previous) return t
    return { ...t, policy: { ...t.policy, buffTarget: member?.charId } }
  })
  return { ...profile, team }
}
export function validateProfile(input, catalog) {
  const p = parse(profileSchema, input)
  const { team, enemy } = p
  if (enemy.incoming && enemy.attacks === 'off')
    throw new InputError('Отключите ручной удар или включите атаки противника.')
  if (enemy.sides && enemy.sides.length !== enemy.count - 1)
    throw new InputError('Число настроек соседних целей должно соответствовать числу противников.')
  if (enemy.nextWave && !enemy.defeatAll) throw new InputError('Для двух волн выберите «Победить всех».')
  const foes = [enemy, ...(enemy.sides ?? []).filter(Boolean), ...(enemy.nextWave?.foes ?? [])]
  if (foes.some((e) => e.boss && e.elite === false))
    throw new InputError('У босса должен быть выбран элитный тип.')
  if (enemy.defeatAll && enemy.reinforcements)
    throw new InputError('Для условия «Победить всех» отключите подкрепления.')
  if (enemy.defeatAll && foes.some((e) => !e.maxHp))
    throw new InputError('Чтобы победить всех, укажите максимум HP каждой цели.')
  if (enemy.defeatAll && p.battle.targetDamage)
    throw new InputError('Выберите одну цель — победить всех или нанести заданный урон.')
  if (enemy.turbulence && enemy.reinforcements) throw new InputError('Отключите подкрепления для «Эха тьмы».')
  if (enemy.turbulence && foes.some((e) => !e.maxHp))
    throw new InputError('Для «Эха тьмы» укажите максимум HP каждой цели.')
  if (enemy.reinforcements && foes.some((e) => !e.maxHp))
    throw new InputError('Для подкреплений укажите максимум HP противника.')
  if (enemy.reinforcements && p.battle.targetDamage)
    throw new InputError('Выберите одну цель — число побеждённых врагов или суммарный урон.')
  if (new Set(team.map((m) => identity(m.charId))).size !== team.length)
    throw new InputError('Две формы одного героя нельзя ставить в один отряд.')
  if (foes.some((e) => new Set(e.weak).size !== e.weak.length))
    throw new InputError('Уязвимости не должны повторяться.')
  const used = new Set()
  const usedCones = new Set()
  for (const m of team) {
    const hero = catalog.characters.find((c) => c.id === m.charId)
    if (!hero) throw new InputError('Персонаж отсутствует в этом снимке данных.')
    if (m.startEnergy != null && (hero.energyMax == null || m.startEnergy > hero.energyMax))
      throw new InputError(
        hero.energyMax == null
          ? hero.name + ' использует особый ресурс вместо энергии.'
          : 'Начальная энергия для ' + hero.name + ' не может превышать ' + hero.energyMax + '.',
      )
    const special = specialTraces(hero.path)
    for (const key of ['elation', 'memo', 'memoTalent']) {
      if (m.skillLevels[key] !== undefined && !special[key])
        throw new InputError('Чужой Путь у навыка персонажа ' + hero.name + '.')
      if (special[key]) m.skillLevels[key] ??= special[key]
    }
    if (m.level && m.level < 80) m.inactiveTraces = inactiveAt(m.level, m.inactiveTraces)
    if (m.lightcone && !catalog.lightcones.some((l) => l.id === m.lightcone.id))
      throw new InputError('Конус отсутствует в этом снимке данных.')
    const source = m.coneSource
    if (source?.copyId) {
      if (usedCones.has(source.copyId)) throw new InputError('Одна копия конуса надета на двух персонажей.')
      usedCones.add(source.copyId)
    }
    if (
      source &&
      (!m.lightcone ||
        source.id !== m.lightcone.id ||
        source.superimposition !== m.lightcone.superimposition ||
        (m.lightcone.level &&
          (m.lightcone.level !== source.level || m.lightcone.ascension !== source.ascension)))
    )
      throw new InputError(
        'Исходная копия конуса не соответствует надетому конусу у героя ' + hero.name + '.',
      )
    if (m.policy.buffTarget && !team.some((t) => t.charId === m.policy.buffTarget && t !== m))
      throw new InputError('Цель усиления должна быть союзником в отряде.')
    const r = m.relics
    if (!r) continue
    if (r.items) {
      try {
        validateItems(r.items, catalog)
      } catch (e) {
        throw new InputError(e.message)
      }
      for (const piece of r.items) {
        if (used.has(piece.id)) throw new InputError('Одна вещь надета на двух персонажей.')
        used.add(piece.id)
      }
    } else {
      for (const [key, kind] of [
        ['set2', 'planar'],
        ['set4', 'cavern'],
      ]) {
        if (r[key] && !catalog.relics.some((s) => s.id === r[key] && s.kind === kind))
          throw new InputError('Проверьте комплект реликвий.')
      }
      if (
        r.pair &&
        (r.set4 ||
          r.pair[0] === r.pair[1] ||
          r.pair.some((id) => !catalog.relics.some((s) => s.kind === 'cavern' && s.id === id)))
      )
        throw new InputError(
          'Для сочетания 2 + 2 нужны два разных пещерных комплекта без бонуса за четыре предмета.',
        )
    }
  }
  return p
}
