// Secondary effects, independently from the initial Break and Super Break hits.
// https://hsr.keqingmains.com/misc/speed-guide/ (turn timing)
// https://www.prydwen.gg/star-rail/guides/elements (duration and target status)
// https://github.com/pzc2004/HSR_Nous/blob/main/src/hsr_nous/sim_schema/docs/01_formula.md
import { breakBase, TOUGHNESS_UNIT } from './formula.js'
import { debuff } from './random.js'
import { affectedPositions, delay, extraState, targetAt } from './targets.js'
const controls = { Fire: 'burn', Ice: 'freeze', Quantum: 'entanglement', Imaginary: 'imprisonment' }
// https://honkai-star-rail.fandom.com/wiki/Toughness
// Failure only prevents the secondary status. Damage and 25% delay still apply.
export function rollBreakStatus(api, entry, position = 0) {
  const element = api.member.element
  return debuff(
    api,
    'Пробитие · ' + (labels[element] ?? 'Заключение') + (position ? ' · цель ' + (position + 1) : ''),
    1.5,
    controls[element] ?? false,
    entry,
    position,
  )
}
const labels = {
  Physical: 'Кровотечение',
  Fire: 'Горение',
  Thunder: 'Шок',
  Wind: 'Выветривание',
  Quantum: 'Связывание',
  Ice: 'Заморозка',
}

// BE is captured when breaking. Def/res/vulnerability/toughness multipliers
// are evaluated at tick time. DOTs remain available to Kafka's detonations.
export function addBreakStatus(api, position = 0) {
  const base = breakBase(api.member.level)
  const en = api.enemy()
  const target = targetAt(api.state, position)
  const el = api.member.element
  const be = api.stats(undefined, false, position).breakEffect
  const cfg = api.ctx.foes[position].cfg
  if (el === 'Fire' && cfg.burnImmune) return
  const toughness = 0.5 + cfg.toughness / TOUGHNESS_UNIT / 40
  const elite = cfg.elite !== false
  if (el === 'Imaginary') {
    api.addDebuff({ key: 'break:prison', stat: 'slow', value: 0.1, duration: 1 }, position)
    delay(target, 0.3 * (1 + be))
    return
  }
  const hit = {
    scaling: 'breakStatus',
    dmgType: 'dot',
    target: 'single',
    position,
    element: el,
    mult: 1,
    breakEffect: be,
  }
  if (el === 'Ice' || el === 'Quantum') {
    if (el === 'Quantum') delay(target, 0.2 * (1 + be))
    extraState(api.state, position).breakControl = {
      owner: api.index,
      name: labels[el],
      stacks: 1,
      hit: { ...hit, dmgType: 'break', base: el === 'Ice' ? base : 0.6 * base * toughness },
    }
    api.inflicted(position, 'break:' + el)
    return
  }
  const key = 'break:' + el + (position ? ':' + position : '')
  const current = en.dots.find((d) => d.key === key)
  const stacks = el === 'Wind' ? Math.min(5, (current?.stacks || 0) + (elite ? 3 : 1)) : 1
  const amount = {
    Fire: base,
    Thunder: 2 * base,
    Wind: base * stacks,
    Physical: Math.min((cfg.maxHp ?? Infinity) * (elite ? 0.07 : 0.16), 2 * base * toughness),
  }[el]
  if (!amount) return
  const status = {
    key,
    position,
    owner: api.index,
    name: labels[el],
    remaining: 2,
    stacks,
    hit: { ...hit, base: amount, dotKey: key },
  }
  if (current) Object.assign(current, status)
  else en.dots.push(status)
  api.inflicted(position, key)
}

export function stackEntanglement(st, ctx, rs) {
  if (!st.shared.breakControl && !st.enemy.sides.some((s) => s.breakControl)) return
  const touched = new Set()
  for (const h of rs.hits) {
    if (h.trigger || h.dmgType === 'dot') continue
    for (const p of affectedPositions(ctx.enemyCount, h.target, h.position)) touched.add(p)
  }
  for (const p of touched) {
    const control = extraState(st, p).breakControl
    if (control?.hit.element === 'Quantum') control.stacks = Math.min(5, control.stacks + 1)
  }
}

export function tickControl(st, api, position = 0) {
  const extras = extraState(st, position)
  const { hit, stacks, name } = extras.breakControl
  const entry = {
    position,
    action: 'breakStatus',
    skillName: name,
    sp: api.sp(),
    energy: api.unit.energy,
    damage: 0,
    hits: [],
  }
  api.deal({ ...hit, mult: stacks }, name, entry)
  api.log(entry)
  delete extras.breakControl
  return hit.element === 'Ice'
}
