// https://www.prydwen.gg/star-rail/characters/sparxie
import { composeHooks, skillBySlot } from './_util.js'
import { bounceSkill, randomHits } from '../bounces.js'
import { check } from '../random.js'
import { affectedPositions } from '../targets.js'
import {
  actor,
  ascension,
  commonHooks,
  cone,
  elationCount,
  elationHit,
  extraAction,
  gainJoke,
  prepareKit,
  refreshAll,
} from './_elation.js'

function consume(api) {
  const c = api.custom
  if (c.thrill > 0) {
    c.thrill--
    if (api.eidolon >= 2) {
      api.addBuff({ key: 'spx:e2', stat: 'critDmg', value: 0.1, maxStacks: 4, duration: 2 })
    }
  } else api.gainSP(-1)
  c.traps++
  const p = cone(api, '23053')
  if (p) {
    api.addBuff({ key: 'spx:cone', stat: 'defIgnore_elation', value: p[5], maxStacks: p[4] })
    if (c.traps === p[6]) api.addBuff({ key: 'spx:promo', stat: 'elation', value: p[3] }, 'team')
  }
  if (c.traps === 3 && api.member.ch._sets[324]) {
    api.addBuff({ key: 'spx:324', stat: 'critDmg', value: 0.32, duration: 3 })
  }
  const wolf = api.findMember('1506')
  if (wolf >= 0) api.ctx.members[wolf].hooks.onSpend?.(actor(api, wolf), api.entry)
}

function farm(api) {
  const c = api.custom
  const [limit, pool, top] = api.skill.params
  const [refund, normal, prize] = api.skillOf('enhancedSkill').params
  c.traps = 0
  // https://astralterminal.net/methodology
  // Draw without replacement within this livestream. Carryover and
  // additional guarantees are unverified, so only model this pool.
  let left = pool,
    winners = top
  while (c.traps < limit && (c.thrill > 0 || api.sp() > 0)) {
    consume(api)
    // Deterministic runs spread the prizes over consecutive draws.
    const old = Math.round((c.draws * top) / pool)
    c.draws++
    const won = api.state.rng
      ? check(api, 'sparxie:gift', winners / left)
      : Math.round((c.draws * top) / pool) > old
    left--
    if (won) {
      winners--
      const tier = ascension(api)
      const extra = tier ? Math.min(tier[3], Math.floor(c.gr / tier[1]) * tier[2]) : 0
      gainJoke(api, prize + extra)
      api.gainSP(refund)
    } else gainJoke(api, normal)
  }
}

function stream(api) {
  // The livestream consumes SP but is not a Skill use. Both parts occur
  // inside ONE actor turn. Only the Enhanced Basic restores Energy.
  api.cast({ ...api.skillOf('skill'), slot: 'livestream' }, { code: 'E', noSP: true })
  const skill = api.skillOf('enhancedBasic')
  const c = api.custom
  const p = api.skillOf('enhancedSkill').params
  const hits = skill.hits.map((hit, i) => ({ ...hit, mult: hit.mult + c.traps * p[i + 3] }))
  const toughness = { ...skill.toughness }
  if (c.gr > 0) {
    const [perTrap, , main, adjacent] = api.skillOf('talent').params
    hits.push(
      elationHit(main, c.gr),
      elationHit(adjacent, c.gr, 'adjacent'),
      ...randomHits(
        api,
        elationHit(perTrap, c.gr, 'random', c.traps),
        [0, ...affectedPositions(api.ctx.enemyCount, 'adjacent')],
        'sparxie:traps',
      ),
    )
    toughness.main += api.skillOf('talent').toughness.main
  }
  api.cast({ ...skill, hits, toughness }, { code: 'A+' })
}

export const override = {
  name: 'Sparxie',
  patchKit(kit, member) {
    prepareKit(kit, member)
    skillBySlot(kit, 'talent').hits = []
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
    return kit
  },
  hooks: composeHooks(commonHooks, {
    onBattleStart(api) {
      api.custom.thrill = api.custom.draws = 0
      if (api.eidolon >= 6) api.addBuff({ key: 'spx:e6', stat: 'resPen', value: 0.2 })
    },
    openingTechnique(api) {
      api.cast('technique', { code: 'T', noSP: true })
    },
    refreshElation(api) {
      const n = api.shared.joke
      const steps = Math.max(0, Math.min(16, Math.floor((api.stats().atk - 2000) / 100)))
      api.addBuff({ key: 'spx:atk', stat: 'elation', value: steps * 0.05 })
      api.addBuff({ key: 'spx:crit', stat: 'critDmg', value: Math.min(10, n) * 0.08 }, 'team')
      if (api.eidolon >= 1)
        api.addBuff({ key: 'spx:e1', stat: 'resPen', value: Math.min(10, n) * 0.015 }, 'team')
      api.addBuff({ key: 'spx:ascend', stat: 'defIgnore', value: ascension(api)?.[0] || 0 }, 'team')
    },
    onMoment(api, moment) {
      const skill = api.skillOf('elation')
      const [bounce, area, count, thrill] = skill.params
      const n = count + (api.eidolon >= 6 ? Math.min(20, moment.counted) : 0)
      const boost = moment.boost * (1 + (ascension(api)?.[4] || 0))
      const hits = [
        elationHit(area * boost, moment.counted, 'aoe'),
        elationHit(bounce * boost, moment.counted, 'random', n),
      ]
      api.cast(bounceSkill(api, skill, hits, 20, 5))
      api.custom.thrill += thrill
    },
    afterMoment(api) {
      if (api.eidolon >= 1) gainJoke(api, 5)
      if (api.eidolon >= 2) {
        api.custom.thrill += 2
        extraAction(api, api.index)
      }
    },
    actions(api) {
      const basic = { code: 'A', slot: 'basic' }
      if (api.mode === 'basicOnly' || (!api.sp() && !api.custom.thrill)) return [basic]
      const enhanced = { code: 'E', run: stream }
      return api.mode === 'skillFirst' ? [enhanced] : [enhanced, basic]
    },
    onHit(api) {
      if (api.hit.dmgType !== 'ult' || api.hit.scaling !== 'atk') return
      const [, base, scale] = api.skillOf('ult').params
      const factor = (base + scale * api.stats().elation) / base
      if (api.result.factors) api.result.factors.base *= factor
      return api.result.total * factor
    },
    onAction(api) {
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot === 'livestream') farm(api)
        if (slot !== 'ult') return
        const n = Math.min(3, elationCount(api))
        api.custom.thrill += n === 3 ? 4 : 1
        if (api.eidolon >= 4) api.addBuff({ key: 'spx:e4', stat: 'elation', value: 0.36, duration: 3 })
        gainJoke(api, params[0] + [0, 2, 4, 8][n] + (api.eidolon >= 4 ? 5 : 0))
        return
      }
      if (slot === 'technique') api.gainSP(params[0])
      if (slot === 'ult' && api.custom.gr > 0) {
        api.deal(elationHit(api.skillOf('talent').params[1], api.custom.gr, 'aoe'), 'Искра', api.entry)
      }
      if (slot === 'livestream') refreshAll(api)
    },
  }),
}
