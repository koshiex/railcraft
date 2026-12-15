// https://www.prydwen.gg/star-rail/characters/hysilens
// https://starrailstation.com/en/character/hysilens
import { affectedPositions, apply, detonate, lands, prepare, targets } from './_dot.js'
import { uniform } from '../random.js'
import { recordDebuff } from './1308_acheron.js'

const types = ['Wind', 'Fire', 'Thunder', 'Physical']

function zone(api) {
  const [, duration, value] = api.skillOf('ult').params
  api.addDebuff({
    key: 'hys:zone',
    persist: true,
    stat: 'defShred',
    value,
    duration,
    tickOnCaster: true,
    label: 'Поле Гисиленсы',
  })
  api.addDebuff({
    key: 'hys:atk',
    group: 'hys:zone',
    persist: true,
    stat: 'atkReduction',
    value: api.skillOf('ult').params[5],
    duration,
    tickOnCaster: true,
  })
  if (api.eidolon >= 4) {
    api.addDebuff({
      // One HaloDebuff has two properties at E4.
      key: 'hys:e4',
      group: 'hys:zone',
      stat: 'resShred',
      value: 0.2,
      duration,
      tickOnCaster: true,
      persist: true,
    })
  }
  api.gainSP(1)
  trace(api)
}

function trace(api) {
  const n = Math.floor((api.stats().effectHitRate - 0.6 + 1e-9) / 0.1)
  const value = 0.15 * Math.max(0, Math.min(6, n))
  api.removeBuff('hys:pearl', 'team')
  const team = api.eidolon >= 2 && api.getBuff('hys:zone', 'enemy')
  if (value) api.addBuff({ key: 'hys:pearl', stat: 'dmgBonus', value }, team ? 'team' : 'self')
}

// Harscyline_00_DOT_MaskCheck in Avatar_Harscyline_00_Ability.
// Only the four original modifiers mask a choice. An E1 copy or
// another hero's status cannot exclude it. All four reopen together.
function choose(api, position, present) {
  const missing = types.filter((el) => !present.some((d) => d.hit?.element === el && !d.key.endsWith(':e1')))
  const choices = missing.length ? missing : types
  if (api.state.rng)
    return choices[Math.floor(uniform(api.state, 'hys:element:' + position) * choices.length)]
  const start = api.custom.next[position] ?? 0
  for (let n = 0; n < types.length; n++) {
    const i = (start + n) % types.length
    if (!choices.includes(types[i])) continue
    api.custom.next[position] = (i + 1) % types.length
    return types[i]
  }
}
function afflict(api, position, technique = false) {
  const [chance, mult, hpCap, limit, duration] = api.skillOf('talent').params
  const present = api.enemy().dots.filter((d) => d.owner === api.index && d.position === position)
  const element = choose(api, position, present)
  const status = element === 'Fire' ? 'burn' : false
  function add(variant) {
    const current = present.find((d) => d.hit?.element === element && d.key.endsWith(':e1') === !!variant)
    const stacks = element === 'Wind' ? Math.min(5, (current?.stacks || 0) + 1) : 1
    apply(api, element, position, element === 'Physical' ? limit : mult * stacks, duration, {
      variant,
      stacks,
      hpCap: element === 'Physical' ? hpCap : undefined,
    })
  }
  const label = technique ? 'Гисиленса · техника' : 'Гисиленса · талант'
  if (lands(api, label, technique ? api.skillOf('technique').params[1] : chance, position, status)) add('')
  // Both GlobalTemplates use two sibling AddModifier tasks. The second
  // has its own Rank01 chance and the same element, even on resistance.
  if (api.eidolon >= 1 && lands(api, 'Гисиленса · копия E1', 1, position, status)) add('e1')
}

export const override = {
  patchKit: prepare,
  hooks: {
    onBattleStart(api) {
      api.custom.next = Array(api.ctx.enemyCount).fill(0)
      api.custom.triggers = {}
      zone(api)
      if (api.eidolon >= 1) api.addBuff({ key: 'hys:e1', stat: 'finalBonus_dot', value: 0.16 }, 'team')
      if (api.ctx.opts.techniques && !['1415', '8007', '8008'].some((id) => api.findMember(id) >= 0)) {
        const repeats = api.skillOf('technique').params[2]
        for (let pass = 0; pass < repeats; pass++)
          for (let i = 0; i < api.ctx.enemyCount; i++) afflict(api, i, true)
      }
    },
    onReinforcement(api) {
      api.custom.next[api.position] = 0
      delete api.custom.triggers[api.position]
      if (api.getBuff('hys:zone', 'enemy')) api.inflicted(api.position, 'hys:zone')
    },
    onTurnStart: trace,
    onAnyActionStart(api) {
      if (!api.isAttack) return
      api.custom.triggers = {}
      // The acting ally supplies the targets, never the Effect Hit Rate.
      for (const pos of targets(api)) afflict(api, pos)
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'skill') {
          for (let p = 0; p < api.ctx.enemyCount; p++) {
            if (!lands(api, 'Гисиленса · уязвимость', params[1], p)) continue
            recordDebuff(api, p)
            api.addDebuff({ key: 'hys:skill', stat: 'vuln', value: params[2], duration: params[3] }, p)
          }
        }
        if (slot === 'ult') zone(api)
      } else {
        const c = api.custom
        if (slot === 'ult') detonate(api, Array(api.ctx.enemyCount).fill(1.5))
        if (!c.ode) return
        if (slot === 'basic') detonate(api, [c.ode[1]])
        if (slot === 'skill') detonate(api, Array(api.ctx.enemyCount).fill(c.ode[2]))
        if (c.current) {
          api.gainEnergy(c.ode[3], api.index, { regen: true })
          c.current = false
        }
      }
    },
    onDotDamage(api) {
      if (api.hit.siren || !api.getBuff('hys:zone', 'enemy')) return
      const c = api.custom
      const p = api.skillOf('ult').params
      const max = api.eidolon >= 6 ? 12 : p[4]
      const mult = p[3] + (api.eidolon >= 6 ? 0.2 : 0)
      const positions = affectedPositions(
        api.ctx.enemyCount,
        api.hit.target,
        api.dot?.position ?? api.hit.position,
      )
      for (const position of positions) {
        const enemy = api.enemy(position)
        if (enemy.inTurn && enemy.sirenTurn !== enemy.turns) {
          enemy.sirenTurn = enemy.turns
          c.triggers[position] = 0
        }
        if ((c.triggers[position] || 0) >= max) continue
        c.triggers[position] = (c.triggers[position] || 0) + 1
        api.deal({ mult, dmgType: 'dot', position, siren: true }, 'Поле Гисиленсы', api.entry)
      }
    },
  },
}
