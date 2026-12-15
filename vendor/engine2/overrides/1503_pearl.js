// https://www.prydwen.gg/star-rail/characters/pearl
import { composeHooks, skillBySlot } from './_util.js'
import { hitPositions } from '../targets.js'
import {
  actor,
  ascension,
  commonHooks,
  cone,
  elationCount,
  elationHit,
  extraAction,
  gainGR,
  partner,
  prepareKit,
  supportGear,
} from './_elation.js'

import { lowest, party, restore } from '../health.js'

function heal(api, ratio, flat, single) {
  const targets = party(api)
  const base = api.stats().def * ratio + flat
  const outgoing = api.stats().elation * 0.2
  const low = lowest(targets)
  for (const t of targets) restore(api, t, base, false, outgoing)
  if (single) restore(api, low, base, false, outgoing)
}

function learning(api, charges) {
  const c = api.custom
  c.lord = partner(api)
  if (c.lord < 0) return
  c.charges = charges
  c.elationLord = api.ctx.members[c.lord].ch.path === 'Elation'
  c.energyReady = c.elationLord
  if (api.eidolon >= 6) api.addBuff({ key: 'pearl:e6', stat: 'resPen', value: 0.2 }, 'team')
}

function ultimate(api) {
  const p = api.skill.params
  const n = elationCount(api)
  gainGR(api, api.index, p[2])
  learning(api, p[0])
  const i = api.custom.lord
  if (i < 0) return
  supportGear(api, i)
  const advance = p[Math.min(3, n) + 2]
  api.advance(advance, i)
  if (api.eidolon >= 2) {
    for (const m of api.ctx.members) {
      if (m.idx !== i && m.idx !== api.index && m.ch.path === 'Elation') api.advance(advance, m.idx)
    }
  }
  if (n >= 4) {
    const factor = api.eidolon >= 2 ? 2 : 1
    extraAction(api, i, { cb: p[7] * factor, punchline: p[6] * factor })
  }
}

function enhanced(api) {
  const c = api.custom
  if (c.elationLord && c.gr > 0) api.deal(elationHit(api.skill.params[4], c.gr, 'aoe'), 'Жемчуг', api.entry)
  if (c.lord >= 0) {
    const lord = actor(api, c.lord)
    const echo = elationHit(api.skillOf('ult').params[1], lord.custom.gr || 0, 'aoe')
    echo.element = api.member.element
    api.dealAs(c.lord, echo, 'Глубокое обучение', api.entry)
    if (api.eidolon >= 6) api.dealAs(c.lord, { ...echo, mult: 2.4 }, 'Глубокое обучение E6', api.entry)
  }
  if (--c.charges === 0 && api.eidolon >= 6) api.removeBuff('pearl:e6', 'team')
  heal(api, api.skill.params[1], api.skill.params[3], true)
}

function nextAttack(api) {
  const effect = api.custom.pending?.[api.actor]
  if (!api.isAttack || !effect) return
  api.custom.pending[api.actor] = null
  // Once per attacked target, not once per hit. A Blast excludes far targets.
  const positions = hitPositions(api.entry, api.actorMember.charId)
  if (!positions.length) return
  let chance = 1
  const direct = api.skill.hits.filter((h) => !h.trigger && !h.additional)
  if (!api.state.rng && direct.length && direct.every((h) => h.target === 'random' && h.position == null)) {
    // Expected distinct recipients of independent draws with replacement.
    const draws = direct.reduce((n, h) => n + (h.count ?? 1), 0)
    chance = 1 - (1 - 1 / positions.length) ** draws
  }
  const hit = elationHit(effect.mult * chance, effect.counted, positions.length > 1 ? 'aoe' : 'single')
  api.dealAs(api.actor, { ...hit, positions }, 'Навык Радости Жемчуг', api.entry)
}

export const override = {
  name: 'Pearl',
  patchKit(kit, member) {
    prepareKit(kit, member)
    skillBySlot(kit, 'ult').hits = []
    skillBySlot(kit, 'elation').hits = []
    skillBySlot(kit, 'enhancedBasic').hits = skillBySlot(kit, 'enhancedBasic').hits.filter(
      (h) => h.scaling === 'def',
    )
    return kit
  },
  hooks: composeHooks(commonHooks, {
    onBattleStart(api) {
      const c = api.custom
      c.charges = c.roundGood = 0
      c.lord = -1
      c.pending = []
      const n = elationCount(api)
      if (api.eidolon >= 1 && n >= 2) {
        api.addBuff({ key: 'pearl:e1', stat: 'elation', value: [0, 0, 0.1, 0.2, 0.6][n] }, 'team')
      }
      if (api.eidolon >= 2) api.addBuff({ key: 'pearl:e2', stat: 'amplification', value: 0.15 }, 'team')
    },
    openingTechnique(api) {
      const [charges, amount] = api.skillOf('technique').params
      gainGR(api, api.index, amount)
      learning(api, charges)
    },
    refreshElation(api) {
      const def = api.stats().def
      const value = def < 2400 ? 0 : 0.32 + 0.03 * Math.floor(Math.min(3600, def - 2400) / 100)
      api.addBuff({ key: 'pearl:def', stat: 'elation', value })
      api.custom.gr = Math.min(api.custom.gr, ascension(api)?.[0] ?? 50)
    },
    onBanger(api) {
      api.addBuff({ key: 'pearl:res', stat: 'effectRes', value: 0.5 }, 'team')
    },
    onMoment(api, moment) {
      const skill = api.skillOf('elation')
      const mult = skill.params[elationCount(api) - 1] * (api.eidolon >= 4 ? 2 : 1) * moment.boost
      api.custom.pending = api.ctx.members.map(() => ({ mult, counted: moment.counted }))
      api.cast(skill)
    },
    onEnemyAttack(api) {
      if (api.calculated) return
      // Scenario damage is the final loss after mitigation. Reconstruct
      // only the Repellency cost, never mitigate or heal the same loss twice.
      if (!api.custom.gr) return
      const [, ratio, , , price] = api.skillOf('talent').params
      let damage = 0
      for (const [n, i] of api.targets.entries())
        damage +=
          api.stats(i).hp * (api.losses?.[n] ?? (n ? api.adjacentLoss : api.primaryLoss) ?? api.hpLoss)
      if (!damage) return
      const cost = (damage * ratio) / (1 - ratio) / price
      api.custom.gr = Math.max(0, api.custom.gr - cost)
      if (!api.custom.gr) api.removeBuff('pearl:res', 'team')
    },
    onAnyTurnStart(api) {
      const c = api.custom
      if (api.actor === api.index) c.roundGood = 0
      if (c.roundGood >= 50) return
      gainGR(api, api.index, 5)
      c.roundGood += 5
    },
    actions(api) {
      if (api.custom.charges > 0) return [{ code: 'A+', slot: 'enhancedBasic' }]
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params } = api.skill
      if (slot === 'ult') ultimate(api)
      if (slot === 'skill') {
        gainGR(api, api.index, params[0])
        heal(api, params[1], params[2], true)
      }
      if (slot === 'enhancedBasic') enhanced(api)
      if (slot === 'elation') {
        const p = cone(api, '23055')
        if (!p) return
        api.gainEnergy(p[1])
        api.addDebuff({ key: 'pearl:cone', stat: 'vuln', value: p[3], duration: p[2] })
        heal(api, p[4], 0, false)
      }
    },
    onAnyAction(api) {
      const c = api.custom
      if (api.actor === c.lord && api.skill.slot === 'ult' && c.energyReady) {
        api.gainEnergy(90)
        c.energyReady = false
      }
      nextAttack(api)
    },
  }),
}
