// https://www.prydwen.gg/star-rail/characters/aha
// 4.7 Wishpower and ascension parameters. See enemy-health.js for Elation Debt.
import { jokeRegion } from '../formula.js'
import { composeHooks, skillBySlot } from './_util.js'
import {
  actor,
  ascension,
  commonHooks,
  cone,
  elationHit,
  gainJoke,
  partner,
  prepareKit,
  refreshAll,
  runMoment,
  supportGear,
} from './_elation.js'

function wish(api, n = 1) {
  api.setEnergy(api.unit.energy + n)
}

function receiveSupport(api, event) {
  if (event.source === api.index || event.target !== api.index || event.kind || api.custom.healUsed) return
  api.custom.healUsed = true
  wish(api)
}

function counted(api, n) {
  if (api.eidolon < 4) return n
  return api.shared.participants.reduce(
    (total, i) => (i === api.index ? total : total + actor(api, i).custom.gr),
    n,
  )
}

function ascend(api) {
  const c = api.custom
  const [cost, , , , advance, duration] = api.skill.params
  wish(api, -cost)
  c.healUsed = false
  c.duration = duration
  api.shared.faces = api.eidolon >= 2 ? 2 : 1
  refreshAll(api)
  api.advanceTimer('ahaMoment', advance)
  if (api.eidolon >= 6 && !c.firstUltimate) {
    c.firstUltimate = true
    gainJoke(api, 100)
    api.advanceTimer('ahaMoment', 1)
  }
}

function selectEmanator(api) {
  const i = (api.custom.lord = partner(api))
  if (i < 0) return
  api.addBuff({ key: 'aha:lord', stat: 'elation', value: api.skill.params[0] }, i)
  supportGear(api, i)
  const p = cone(api, '23065')
  if (p && api.unit.turns >= (api.custom.coneReady || 0)) {
    gainJoke(api, p[1])
    api.custom.coneReady = api.unit.turns + p[2]
    api.addBuff({ key: 'aha:cone', stat: 'defIgnore', value: p[3] }, 'team')
  }
}

export const override = {
  name: 'Aeon ★ Aha',
  patchKit(kit, member) {
    prepareKit(kit, member)
    kit.energyMax = 10
    // Five separate bounces, each worth five displayed points of toughness.
    skillBySlot(kit, 'ult').hits[1].countParam = 2
    skillBySlot(kit, 'ult').toughness = { aoe: 60, random: 75 }
    skillBySlot(kit, 'skill').hits[0].asFua = true
    return kit
  },
  hooks: composeHooks(commonHooks, {
    resolveCast(api) {
      const q = api.skill
      if (q.slot !== 'ult') return
      const [area, bounce] = q.hits
      const asFua = !!api.shared.ultsAsFua
      const parts = [{ aoe: 60, hits: [{ ...area, asFua }] }]
      for (let i = 0; i < bounce.count; ++i)
        parts.push({ random: 15, hits: [{ ...bounce, count: 1, asFua }] })
      return { ...q, toughness: { ...q.toughness, parts } }
    },
    onBattleStart(api) {
      api.custom.lord = -1
      api.setEnergy(api.eidolon >= 1 ? 5 : 0)
      if (api.eidolon >= 1) api.addBuff({ key: 'aha:e1', stat: 'amplification', value: 0.15 }, 'team')
      api.advance(0.3)
    },
    openingTechnique(api) {
      runMoment(api, api.skillOf('technique').params[0])
    },
    onPunchline(api) {
      const p = api.skillOf('talent').params
      if (api.custom.thresholdUsed || api.shared.joke < p[1]) return
      api.custom.thresholdUsed = true
      wish(api, p[2])
      api.addBuff({ key: 'aha:crit', stat: 'critDmg', value: p[8], duration: p[9] }, 'team')
    },
    onRestored: receiveSupport,
    onShielded: receiveSupport,
    refreshElation(api) {
      const speed = api.stats().spd
      const tier = ascension(api)
      api.addBuff({ key: 'aha:speed', stat: 'elation', value: speed >= 150 ? 1.5 : speed >= 125 ? 1.2 : 0 })
      api.addBuff({ key: 'aha:def', stat: 'defIgnore', value: tier?.[1] || 0 })
      api.addBuff({ key: 'aha:rate', stat: 'critRate', value: tier?.[2] || 0 })
    },
    onMoment(api, moment) {
      const skill = api.skillOf('elation')
      const [mult] = skill.params
      api.cast({
        ...skill,
        moment,
        hits: [elationHit(mult * moment.boost, counted(api, moment.counted), 'aoe')],
      })
    },
    // Keep the rider on the same recipients and receipt until all damage
    // is credited. A lethal first component must not replace a target here.
    onDebuffsResolved(api) {
      const { moment } = api.skill
      if (api.actor !== api.index || !moment || (moment.standalone && moment.trueRef == null)) return
      const ratio = api.skill.params[1]
      const nonTrue =
        moment.trueRef ?? api.state.dmg - moment.damage - (api.state.byType.true - moment.trueDamage)
      api.deal(
        {
          scaling: 'true',
          mult: moment.trueRatio ?? ratio * (api.eidolon >= 4 ? 1.25 : 1),
          ref: nonTrue,
          target: 'aoe',
          dmgType: 'true',
        },
        'Истинный урон Момента Ахи',
        api.entry,
      )
    },
    onTurnStart(api) {
      if (api.custom.duration > 0 && --api.custom.duration === 0) api.shared.faces = 0
      refreshAll(api)
    },
    onAnyTurnStart(api) {
      if (api.actor === api.custom.lord) wish(api)
    },
    ultReady(api) {
      return api.unit.energy >= api.skillOf('ult').params[0]
    },
    actions(api) {
      if (api.teamSize === 1) return [{ code: 'A', slot: 'basic' }]
    },
    onHit(api) {
      // Regular Elation attacks use Certified Banger, not the shared pool.
      // Explicit hit.joke already accounts for Instant / supplemental hits.
      if (api.hit.scaling !== 'elation' || api.hit.joke != null) return
      const factor = jokeRegion(counted(api, api.custom.gr)) / jokeRegion(api.shared.joke)
      if (api.result.factors) api.result.factors.bonus *= factor
      return api.result.total * factor
    },
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'before') {
        if (slot === 'ult') ascend(api)
        if (slot === 'skill') selectEmanator(api)
        return
      }
      if (slot === 'skill' && api.custom.lord >= 0) {
        const echo = elationHit(0.2, counted(api, api.custom.gr), 'aoe')
        echo.element = api.ctx.members[api.custom.lord].element
        api.deal(echo, 'Эманатор Радости', api.entry)
        api.gainSP(1)
      }
      if (['basic', 'skill', 'elation'].includes(slot)) wish(api)
    },
  }),
}
