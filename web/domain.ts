import { spiritName } from '../shared/spirits.js'
import type { z } from 'zod'
import { profileSchema } from '../shared/schema.js'
import { equipped, parseInventory, SLOTS } from '../shared/inventory.js'
import { coneLevel, wornCone } from '../shared/progression.js'

export type Profile = z.infer<typeof profileSchema>
export type Member = Profile['team'][number]
export type Enemy = Profile['enemy']
export type ElementKey = Enemy['weak'][number]
export type Relics = NonNullable<Member['relics']>
export type Manual = Extract<Relics, { set4: unknown }>
export type Inventory = ReturnType<typeof parseInventory>
export type Piece = Inventory['items'][number]
export type Preset = { name: string; note?: string; profile: Profile; training?: boolean }
type Entry = { id: string; name: string; nameEn: string }
export type RotationExample = {
  title: string
  source: string
  url: string
  detail: string
  profile: Profile
  charId: string
  metric: 'damage' | 'energy'
  sequence: string[]
  checks: { label: string; expected: number; at: number[]; tolerance: number; type?: string }[]
}
export type Character = Entry & {
  energyMax: number | null
  path: string
  element: ElementKey
  support: 'auto' | 'custom' | 'tested'
  rarity: number
  member: Member
  guide: string | null
  minor: [string, number][]
  levelBonuses: Record<number, Record<string, number>>
}
export type Stage = {
  key: string
  encounter: number
  stageId: number
  level: number
  mode: Enemy['mode']
  notes: string[]
  positions: { id: number; phases: number; foe: NonNullable<NonNullable<Enemy['sides']>[number]> }[]
}
export type Catalog = {
  stages: Stage[]
  enemySources: Record<
    string,
    Pick<Enemy, 'controlRes' | 'statusRes'> & {
      id: string
      hpBase: number
      speedBase: number
      resBase: number
      url: string
    }
  >
  importByUid: boolean
  observations: {
    name: string
    caption: string
    detail: string
    source: string
    sensitivity: string
    digits: number
    observed: number
    worksheet: number
    actual: number
    upper: number
    alternative?: { detail: string; values: number[]; url?: string }
    precision?: { detail: string; low: number; high?: number; panel?: string }
    url: string
    screenshot: string
    worksheetImage?: string
  }[]
  clocks: { yao: number; spark: number; eidolon: number; speed: number; second: number; count: number }[]
  rotations: RotationExample[]
  fieldChecks: {
    title: string
    url: string
    clip?: string
    source?: string
    related?: { url: string; title: string }[]
    detail: string
    rows: { label: string; expected: number[]; actual: number[]; tolerance: number }[]
  }[]
  benchmarks: {
    replay?: {
      profile: Profile
      charId: string
      action: string
      type?: string
      count?: boolean
      recovery?: boolean
      incoming?: 'raw' | 'mitigated' | 'taken' | 'energy'
    }
    name: string
    expected: number
    actual: number
    tolerance: number
    detail: string
    url: string
    source: string
    screenshot?: string
    related?: { url: string; title: string }[]
    parts?: number[]
    observedParts?: number[]
  }[]
  characters: Character[]
  lightcones: (Entry & { path: string; rarity: number; support: string; owners: string[]; note: string })[]
  relics: (Entry & { kind: string })[]
  farms: { id: string; kind: 'cavern' | 'planar'; name: string; power: number; sets: string[] }[]
  enemies: Enemy[]
  model: string
  snapshot: string
  release: string
  rolls: Record<string, number>
}
export type Factors = {
  base: number
  final: number
  bonus: number
  crit: number
  def: number
  res: number
  vulnerability: number
  toughness: number
  rolls: number
  chance: number
  critDmg: number
  critWeights?: number[]
  critDamages?: number[]
  critRates?: number[]
  critCount?: number
}
export type IncomingDamage = {
  fear?: boolean
  ward?: boolean
  statue?: boolean
  raw: number
  defense: number
  mitigation: number
  taken: number
  lethal?: boolean
  blocked?: number
  absorbed?: number
  collective?: { before: number; absorbed: number; after: number }
  shieldBefore?: number
  shieldAfter?: number
  diverted?: number
  transferred?: number
}
export type AttackEnergy = {
  attacks: number
  base: number
  generated: number
  credited: number
  overflow: number
  sprite?: number
  drained?: number
}
export type EnemyEffect = {
  kind: string
  clipped?: number
  advanced?: number
  success: boolean
  chance: number
  turns?: number
  amount?: number
  stacks?: number
  delay?: number
  attempts?: number
  landed?: number
  blocked?: string
}
export type EnemyMove = {
  filth?: number
  absorbed?: number
  morale?: number
  feixiao?: boolean
  feixiaoAt?: number[]
  joy?: { assistants: number; factor: number; main: number }
  windStacks?: number
  charmed?: string
  reload?: number
  singers?: number
  stormride?: boolean
  soda?: number
  statueBonus?: number
  power?: boolean
  barriers?: number[]
  captive?: string
  released?: string
  hpScale?: number
  sanction?: number
  charge?: number
  advanced?: boolean
  id: number
  attackId: number
  target: string
  strength: number
  energy: number
  scale?: number
  adjacent?: number
  adjacentEnergy?: number
  aim?: string
  aimed?: string[]
  levels?: number
  delay?: number
  healing?: number
  restored?: { position: number; hp: number }[]
  spLost?: number
  bounces?: number
  hits?: number
  repeat?: boolean
  split?: number
  reaction?: boolean
  sweep?: string
  helping?: number
  missed?: boolean
  afflicted?: { charId: string; owner?: string; effects: EnemyEffect[] }[]
}
export type Rescue = {
  source: string
  dragonLoss?: number
  cocoon?: boolean
  hpRatio: number
  hp: number
  energy?: number
}
type PeriodicDamage = {
  healed?: number
  trigger?: number
  stacks?: number
  before: number
  after: number
  amount: number
  left: number
  incoming?: {
    charId: string
    owner?: string
    hpBefore: number
    hpAfter: number
    damage: IncomingDamage
    rescue?: Rescue
  }[]
}
export type Incoming = {
  corrosion?: { before: number; after: number; cost: number; extra?: number }
  rescue?: Rescue
  maxHp?: number
  owner?: string
  energyAfterReactions?: number
  mark?: {
    kind: 'aquila' | 'oronyx' | 'mixed'
    source: number
    triggered: boolean
    drained?: number
    shared?: number
    damage?: IncomingDamage
    rescue?: Rescue
    effects?: EnemyEffect[]
    transfers?: { charId: string; damage: IncomingDamage; rescue?: Rescue }[]
  }
  regeneration?: Omit<AttackEnergy, 'attacks' | 'sprite' | 'drained'> & { special?: boolean }
  woke?: boolean
  antinomy?: { before: number; added: number }
  effects?: EnemyEffect[]
  bonus?: string
  damage?: IncomingDamage
  indirect?: boolean
  burn?: { chance: number; success: boolean }
  windShear?: { chance: number; success: boolean; stacks: number }
  charId: string
  hpBefore: number
  hpAfter: number
  energyBefore: number
  energyAfter: number
}
type CombatSnapshot = {
  sp: number
  memo?: boolean
  squamaUsed?: number
  energy: number
  cost: number
  hpRatio: number
  hpLimit?: number
  stats: Omit<Panel, 'level' | 'element' | 'charId' | 'dmgBonus'>
  effects: {
    source: string | null
    stat: string
    value: number
    remaining: number | null
    stacks: number
    enemy: boolean
  }[]
}
export type Action = {
  actor?: string
  wave?: 1 | 2
  arrivals?: { sharedWith?: number; position: number; name: string; hp: number; paid: number; bar: number }[]
  leaving?: number[]
  followerCost?: { paid: number; hpLeft: number; extra: boolean }
  swarm?: {
    spd: number
    charges: number
    corrosion: number
    selected?: string
    enhanced: boolean
    open: boolean
    skill?: number
    attack?: number
    healed?: number
  }
  hype?: {
    kind: 'rehearsal' | 'speed' | 'elation' | 'enjoy' | 'sweep'
    position: number
    punchline?: number
    vuln?: number
    turns?: number
    haste?: number
    targets?: number[]
    enjoyed?: number[]
    impacts?: { position: number; damage: number; paid: number; bar: number }[]
  }
  lycan?: {
    kind: 'stack' | 'start' | 'break' | 'end'
    count: number
    max: number
    until?: number
    haste?: number
    position: number
  }
  potentialHeal?: number
  zandar?: {
    reload?: number
    mode: 'disputation' | 'evolution'
    count: number
    threshold: number
    vulnerability: number
    switched: boolean
  }
  summon?: { owner: string; position: number; hp: number }[]
  fear?: boolean
  replaced?: number[]
  hearse?: { absorbed: number[]; ratio: number }
  invasion?: { hp: number; overkill: number }
  phase?: {
    kind: 'dream' | 'embers' | 'legion'
    hp: number
    overkill: number
    energy: { charId: string; amount: number }[]
  }
  defeat?: {
    statue?: { kind: 'honor' | 'barrier'; targets: string[]; bonus?: number; power: boolean }
    burst?: {
      kind?: 'fish' | 'spear' | 'brood' | 'foam' | 'hound'
      blocked?: boolean
      speed?: number
      bleed?: number
      defDown?: number
      position: number
      damage: number
      paid: number
      bar: number
      stacks?: number
    }[]
    division?: { root: number; children: number[]; last: boolean; punchline?: number; omitted?: number }
    minion?: boolean
    copy?: { amount: number }
    type: string
    code: string
    number: number
    overkill: number
    energy: number
    awakened?: { charId: string; energy: number; healing: number }
    lifted?: string
    vesselLoss?: { owner: number; amount: number; power: number; layers: number; restored: boolean }
    archerLoss?: { owner: number; amount: number }
    lotusSP?: number
    prize?: { kind: 'sp' | 'energy' | 'both'; sp: number; energy: { charId: string; amount: number }[] }
  }
  resurgence?: boolean
  position?: number
  focus?: number
  sam?: {
    mode: 'guard' | 'open' | 'burning'
    energy: number
    spd: number
    skills?: number[]
    spent?: number
    cost?: number
    fire?: number
    end?: 'energy' | 'break'
    restored?: number
    selfLoss: number
  }
  stageCharge?: number
  warArmor?: (number | null)[]
  maxArmor?: (number | null)[]
  armorDelays?: number[]
  shattered?: number[]
  armorEnergy?: number
  glory?: number
  titanBonus?: boolean
  titanEnergy?: { charId: string; amount: number }[]
  armorLoss?: { position: number; amount: number }[]
  targetBars?: number[]
  targetExo?: number[]
  targetDamage?: number[]
  checks?: { kind: string; chance: number; success: boolean }[]
  snapshot?: CombatSnapshot
  punchline?: number
  ahaSpeed?: number
  fixedMoment?: boolean
  memCharge?: number
  memCarry?: number
  volley?: { first: number; last: number; boxes: number; final: boolean }
  heals?: {
    source: string
    target: string
    memo?: boolean
    before: number
    after: number
    max: number
    healing: number
    restored: number
  }[]
  incoming?: Incoming[]
  duel?: {
    kind: 'start' | 'strike' | 'progress' | 'lost' | 'won' | 'break' | 'defeated'
    charId: string
    limit: number | null
    left: number | null
    enemyStacks: number
    stacks: number
  }
  corrosion?: {
    before: number
    after: number
    targets: number
    restored: number
    renewal: boolean
    bonus?: number
    memo?: boolean
  }
  choirShield?: { before: number; after: number; added: number; layers: number }
  enemyMove?: EnemyMove
  environment?: {
    kind: 'reflection' | 'soda'
    position: number
    count: number
    damage: number
    paid: number
    defDown?: number
  }
  barriers?: number[]
  dispelled?: number[]
  rebirth?: { healed: number; haste: number; spd: number; overkill: number }
  stripped?: { slot: number; effect: 'bonus' | 'power' | 'rebirth' }[]
  bliss?: { success: boolean; chance: number; restored: number }
  devour?: {
    kind: 'take' | 'return' | 'break' | 'death' | 'release'
    position: number
    victim: string
    left: number
    limit: number
    stolen: number
    bonus: number
    healed: number
    clipped: number
    beneficiary?: string
    reward?: number
    turns?: number
  }[]
  brood?: {
    kind: 'incubate' | 'hatch' | 'rush' | 'follow' | 'rain'
    count?: number
    eggs?: number
    paid?: number
    at?: number
    early?: boolean
    broken?: boolean
  }
  beacon?: { source: number; levels: number; disrupted?: boolean }
  waveAdvances?: { position: number; limit: number }[]
  dream?: {
    kind: 'hunt' | 'night' | 'buff' | 'sleep'
    bonus?: number
    reverted?: string
    captives?: string[]
    energy?: { charId: string; amount: number }[]
  }
  lifted?: 'oronyx'
  expired?: { charId: string; rescue?: Rescue }
  outrage?: boolean
  vessels?: {
    kind: 'summon' | 'assist' | 'charge' | 'release'
    count: number
    power: number
    paid?: number
    healed?: number
  }
  oven?: {
    stage: 'charge' | 'discharge' | 'explosion'
    heat: number
    charging: boolean
    loss?: { position: number; amount: number }[]
  }
  sanctions?: { position: number; charge: number }[]
  extraAction?: boolean
  recovered?: boolean
  antinomy?: { paid: number; absorbed: number }
  affliction?: PeriodicDamage & { kind: string }
  burn?: PeriodicDamage
  windShear?: PeriodicDamage & { stacks: number }
  nikador?: number
  targeting?: {
    path?: string[]
    focus: string
    reason: 'weighted' | 'uniform' | 'draw' | 'locked' | 'taunt' | 'territory' | 'nemesis' | 'hpRatio'
    odds: { charId: string; chance: number }[]
  }
  frozen?: boolean
  controlled?: boolean
  av: number
  cycle: number
  charId: string | null
  action: string
  skillId?: string
  skillName: string | null
  exo?: number
  sp: number
  damage: number
  energy: number | null
  toughness: number
  broken: boolean
  hits: {
    memo?: boolean
    partial?: boolean
    exo?: boolean
    positions?: number[]
    shares?: number[]
    charId: string | null
    element: ElementKey | null
    damage: number
    type: string
    factors: Factors | null
  }[]
}
export type Panel = Record<
  | 'hp'
  | 'atk'
  | 'def'
  | 'spd'
  | 'critRate'
  | 'critDmg'
  | 'breakEffect'
  | 'elementDmg'
  | 'energyRegen'
  | 'effectHitRate'
  | 'effectRes'
  | 'outgoingHeal'
  | 'elation'
  | 'level',
  number
> & { charId: string; element: ElementKey; dmgBonus: Record<string, number> }
type Reinforcements = {
  minionDamage?: number
  minionKills?: number
  continuations?: number
  omittedHP?: number
  copyDamage?: number
  copyKills?: number
  removedHP?: number
  entryLoss?: number
  selfLoss?: number
  healed?: number
  finite?: boolean
  goal: number
  defeats: number
  effective: number
  overkill: number
}
export type Report = {
  firstLethal?: FirstLethal
  stoppedAt?: number
  dreamWipe?: number
  aha?: { base: number; speed: number; source: 'default' | 'account' | 'party' }
  transition?: { at: number; spent: number }
  reinforcements?: Reinforcements
  reachedAt?: number | null
  spentCycles?: number | null
  model: string
  snapshot: string
  release: string
  total: number
  dpav: number
  totalAV: number
  cycles: number[]
  timeline: Action[]
  turbulence?: { damage: number; share: number; hits: number }
  byType: Record<string, number>
  byTarget: {
    wave?: 1 | 2
    waiting?: boolean
    sharedWith?: number
    storyBlocked?: number
    minion?: { kind: string; spawnHP: number; dismissedHP: number; dismissed: boolean }
    copy?: { owner: string; spawnHP: number; dismissedHP: number; dismissed: boolean; phase: number }
    name?: string
    position: number
    damage: number
    breaks: number
    hpLeft?: number
    invasion?: { hp: number; suppressed: number }
    phase?: number
    selfLoss?: number
    healed?: number
    debt?: { occupied: number; entryLoss: number }
    defeats?: number
    effective?: number
    overkill?: number
  }[]
  rotation: Record<string, string>
  warnings: string[]
  breaks: number
  maxSP: number
  panels: Panel[]
  byMember: {
    charId: string
    support?: Support
    resource: { cost: number; nextCost?: number; max: number | null; special: boolean }
    hpRatio: number
    initialHpRatio?: number
    openingHpRatio?: number
    hpLimit?: number
    prana?: number
    enemyEnergy?: AttackEnergy
    antinomy?: { grants: number; used: number; expired: number; added: number }
    spriteReceived?: { raw: number; taken: number; absorbed: number; blocked: number; defeats?: number }
    received?: { raw: number; taken: number; firstLethal?: number; absorbed: number; blocked: number }
    healing: number
    restored: number
    share: number
    damage: number
    turns: number
    actions: Record<string, number>
  }[]
  critSample: null | { samples: number; mean: number; p10: number; p50: number; p90: number; groups: number }
  search: {
    strategy: string
    expanded?: number
    fixedPriorities?: number
    priorities?: ('A' | 'E' | null)[]
    baseline_skillFirst?: number
    baseline_basicOnly?: number
    index?: number
    seed?: number
    fallback?: number
  }
}
export type Support = { kind: 'ally' | 'healing' | 'preference' | 'team'; target?: string; auto?: boolean }
export function supportLabel(c: Catalog, s: Support) {
  if (s.kind === 'team') return 'Усиление всей команды'
  if (!s.target) return 'Приоритет зависит от действующих Од'
  const label =
    s.kind === 'healing'
      ? 'Цель лечения'
      : s.kind === 'preference'
        ? 'Первая цель в приоритете'
        : 'Цель усиления'
  return label + (s.auto ? ' (авто)' : '') + ' · ' + hero(c, s.target).name
}
export type FirstLethal = { charId: string; av: number }
export type Row = {
  stoppedAt?: number
  enemyEnergy?: AttackEnergy
  dreamWipe?: number
  firstLethal?: FirstLethal
  precise?: import('./sheets').Values
  retarget?: { charId: string; from: string; to: string }[]
  reinforcements?: Reinforcements
  speed: number
  critRate: number
  breakEffect: number
  effectHitRate: number
  hp: number
  turns: number
  ults: number
  delta: number | null
  difference: number
  total: number
  damage: number
  rotation: string
  breaks: number
  reachedAt?: number | null
  spentCycles?: number | null
}
export type Ranked = { baseline: number; rows: (Row & { index: number })[] }
export type Weights = { baseline: number; rows: (Row & { stat: string; value: number })[] }
export type Stored = Preset & { id: string; date: number }
export const teamColors = ['var(--fg)', 'var(--muted)', 'var(--gravel)', 'var(--soft)']
export const elements: Record<ElementKey, string> = {
  Physical: 'Физический',
  Fire: 'Огненный',
  Ice: 'Ледяной',
  Thunder: 'Электрический',
  Wind: 'Ветряной',
  Quantum: 'Квантовый',
  Imaginary: 'Мнимый',
}
export const paths: Record<string, string> = {
  Warrior: 'Разрушение',
  Rogue: 'Охота',
  Mage: 'Эрудиция',
  Shaman: 'Гармония',
  Warlock: 'Небытие',
  Knight: 'Сохранение',
  Priest: 'Изобилие',
  Memory: 'Память',
  Elation: 'Радость',
}
export const stats: Record<string, string> = {
  hp: 'HP',
  def: 'Защита',
  atk: 'Сила атаки',
  spd: 'Скорость',
  critRate: 'Крит. шанс',
  critDmg: 'Крит. урон',
  atkPct: 'Атака %',
  hpPct: 'HP %',
  defPct: 'Защита %',
  breakEffect: 'Эффект пробития',
  energyRegen: 'Бонус восст. энергии',
  effectHitRate: 'Шанс попадания',
  effectRes: 'Сопр. эффектам',
  elementDmg: 'Бонус урона',
  outgoingHeal: 'Исходящее лечение',
  elation: 'Радость',
  ...Object.fromEntries(Object.entries(elements).map(([k, v]) => ['dmgBonus_' + k, v + ' урон'])),
}
export const skills: Record<string, string> = {
  basic: 'Базовая атака',
  skill: 'Навык',
  ult: 'Сверхспособность',
  talent: 'Талант',
  fua: 'Бонус-атака',
  dot: 'Периодический',
  break: 'Пробитие',
  superBreak: 'Сверхпробитие',
  additional: 'Доп. урон',
  elation: 'Радость',
  true: 'Истинный',
  memo: 'Дух памяти',
  memoTalent: 'Талант духа памяти',
  technique: 'Техника',
  enhancedBasic: 'Усил. базовая',
  enhancedSkill: 'Усил. навык',
}
export const traceNames = {
  ...skills,
  memo: 'Навык духа памяти',
  memoTalent: 'Талант духа памяти',
  elation: 'Навык Радости',
} as Record<string, string>
export const actions: Record<string, string> = {
  defeat: 'Победа',
  phase: 'Смена фазы',
  invasion: 'Ненасытность II',
  summon: 'Призыв копий',
  rebirth: 'Возрождение',
  arrival: 'Призыв',
  sting: 'Действие жаложука',
  swarm: 'Пробитие босса',
  tide: 'Действие прислужника',
  wave: 'Вторая волна',
  'E*': 'Бесплатный навык',
  AS: 'Помощь',
  W: 'Провокация',
  'Q+': 'Финальный удар',
  'E++': 'Усил. навык II',
  'E×2': 'Копия навыка',
  breakStatus: 'Эффект пробития',
  A: 'Базовая атака',
  E: 'Навык',
  Q: 'Сверхспособность',
  F: 'Бонус-атака',
  M: 'Дух памяти',
  'A+': 'Усил. базовая',
  'A++': 'Усил. базовая II',
  'A+++': 'Усил. базовая III',
  'E+': 'Усил. навык',
  DoT: 'Периодический урон',
  trigger: 'Срабатывание',
  enemy: 'Ход противника',
  burn: 'Горение от Сэма',
  windShear: 'Выветривание от жаложуков',
  turbulence: 'Турбулентность памяти',
  armor: 'Восстановление брони',
  recover: 'Возврат стойкости',
  delay: 'Задержка хода',
  X: 'Навык Радости',
  AHA: 'Момент Ахи',
  custom: 'Доп. урон',
  T: 'Техника',
  wait: 'Пропуск',
}
export const slots: Record<string, string> = Object.fromEntries(
  SLOTS.map((k, i) => [k, ['Голова', 'Руки', 'Тело', 'Ноги', 'Сфера', 'Верёвка'][i]]),
)
export const flat = (s: string) => ['hp', 'def', 'spd', 'atk'].includes(s)
export const fmt = (v: number, digits = 0) =>
  v.toLocaleString('ru-RU', { maximumFractionDigits: digits, useGrouping: 'always' })
export const percent = (n: number, d = 1) => fmt(n * 100, d) + '%'
export const statValue = (key: string, n: number) => (flat(key) ? fmt(n, 2) : percent(n, 2))
export const diff = (v: number | null) => (v == null ? '—' : (v > 0 ? '+' : '') + fmt(v, 2) + '%')
export const lethalText = (c: Catalog, hit: FirstLethal) =>
  'Не хватило HP · ' + hero(c, hit.charId).name + ' · ' + fmt(hit.av, 2) + ' AV'
export const dreamWarning = (at: number) =>
  'На ' + fmt(at, 2) + ' AV Мем захватил весь отряд. Бой завершён без победы.'
export const lethalWarning = (c: Catalog, hit: FirstLethal, stoppedAt?: number) =>
  lethalText(c, hit) +
  (stoppedAt != null
    ? '. Расчёт остановлен на этом ударе.'
    : '. Расчёт продолжился с 1 HP. Время и урон после этого удара условны.')
export const hero = (c: Catalog, id: string) => c.characters.find((x) => x.id === id)!
export const lcName = (c: Catalog, m: Member) =>
  (c.lightcones.find((x) => x.id === m.lightcone?.id)?.name || 'Без конуса') +
  (m.lightcone?.level ? ' · ' + coneLevel(m.lightcone) : '')
export const setName = (c: Catalog, id: string | null) =>
  c.relics.find((r) => r.id === id)?.name || 'Без комплекта'
export const levels = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i)
export function fileText(value: unknown) {
  const compact = JSON.stringify(value)
  return compact.length > 500000 ? compact : JSON.stringify(value, null, 2)
}
export const writeFile = (name: string, value: unknown) =>
  download(name + '.json', new Blob([fileText(value)], { type: 'application/json' }))

export function download(filename: string, blob: Blob) {
  const a = document.createElement('a')
  a.download = filename
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export const recipientName = (c: Catalog, id: string): string => spiritName(id) ?? hero(c, id)?.name ?? id
export const enemyEffects: Record<string, string> = {
  fearPre: 'Преследующий ужас',
  fear: 'Ужас',
  prana: 'Поглощение чёрной праны',
  bliss: 'Блаженство',
  domination: 'Подчинение',
  entangle: 'Связывание',
  outrage: 'Ярость',
  stun: 'Оглушение',
  sleep: 'Сон',
  freeze: 'Заморозка',
  delay: 'Задержка',
  imprisonment: 'Заключение',
  strong: 'Сильная реверберация',
  gepardSign: 'Метка Гепарда',
  reverberation: 'Реверберация',
  burn: 'Горение',
  samBurn: 'Горение',
  bleed: 'Кровотечение',
  shock: 'Шок',
  wind: 'Выветривание',
  windShear: 'Выветривание',
  defDown: 'Снижение защиты',
  slow: 'Замедление',
  fatigue: 'Снижение урона',
  weaken: 'Снижение АТК',
  vulnerable: 'Уязвимость',
}
export function eventActor(c: Catalog, r: Report, e: Action) {
  if (e.enemyMove?.charmed) return recipientName(c, e.enemyMove.charmed)
  if (e.charId) return recipientName(c, e.charId)
  if (e.action === 'wave') return 'Зал'
  if (e.action === 'turbulence' || e.defeat?.code === 'turbulence') return 'Эхо тьмы'
  if (e.action === 'AHA') return 'Аха'
  return (
    r.byTarget[e.position ?? 0]?.name ?? (e.actor && !/[\u4e00-\u9fff]/.test(e.actor) ? e.actor : 'Противник')
  )
}
export function eventLabel(e: Action) {
  if (e.zandar?.switched) return 'Смена режима'
  if (e.replaced?.length) return 'Замена копий'
  if (e.hearse) return 'Поглощение копий'
  if (e.action === 'environment') return 'Урон противникам'
  if (e.expired) return 'Лунный кокон рассеялся'
  if (e.affliction) return enemyEffects[e.affliction.kind] ?? 'Периодический урон'
  if (e.enemyMove?.charmed) return 'Подчинение'
  if (e.enemyMove?.feixiao) return 'Небесные узы'
  if (e.enemyMove?.reaction) return 'Ответное действие'
  if (e.enemyMove?.target === 'aim') return 'Захват цели'
  if (e.enemyMove?.target === 'prepare') return e.enemyMove.afflicted ? 'Наложение эффекта' : 'Подготовка'
  if (e.action === 'enemy' && e.incoming) return 'Атака противника'
  return actions[e.action] || 'Доп. действие'
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось выполнить действие')
export async function request<T>(name: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(
    '/api/' + name,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        }
      : { signal },
  )
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Ошибка расчёта')
  return data
}
export function replaceMember(p: Profile, i: number, m?: Member): Profile {
  const team = m
    ? i === p.team.length
      ? [...p.team, m]
      : p.team.with(i, m)
    : p.team.filter((_, index) => i !== index)
  return withTeam(p, team)
}
export function withTeam(p: Profile, team: Member[]): Profile {
  return {
    ...p,
    team: team.map((t) =>
      t.policy.buffTarget && !team.some((a) => a.charId === t.policy.buffTarget)
        ? { ...t, policy: { ...t.policy, buffTarget: null } }
        : t,
    ),
  }
}

/** Only the item properties needed to reassign the copies across scans. */
export function fromInventory(inventory: Inventory, c: Catalog, m: Member): Member {
  const char = inventory.characters.find((t) => t.charId === m.charId)
  const cone = inventory.cones.find((t) => t.owner === m.charId && c.lightcones.some((l) => l.id === t.id))
  return {
    ...m,
    ...char,
    level: char ? char.level : m.level,
    inactiveTraces: char ? char.inactiveTraces : m.inactiveTraces,
    affinitive: char ? char.affinitive : m.affinitive,
    relics: { items: equipped(inventory.items, m.charId) },
    statOverrides: {},
    lightcone: cone ? wornCone(cone) : (inventory.configuredCones?.[m.charId] ?? null),
    coneSource: cone,
  }
}

/** Keep the current party order, per-member rotation and support targets.
 * A file with even one missing form/slot cannot replace the party as a whole. */
export function refreshedTeam(inventory: Inventory, c: Catalog, p: Profile) {
  const team = []
  for (const prev of p.team) {
    if (!inventory.characters.some((row) => row.charId === prev.charId)) return
    const m = fromInventory(inventory, c, prev)
    if (!m.relics || !('items' in m.relics) || m.relics.items.length !== 6) return
    team.push(m)
  }
  return team
}
