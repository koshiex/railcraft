// https://www.prydwen.gg/star-rail/characters/himeko/
// https://hsr.keqingmains.com/misc/5s-at-a-glance/
import { erudition, followUp, hpFraction, targetsHit } from './_erudition.js'
import { levelOf, skillBySlot } from './_util.js'

function critical(api) {
  if ((api.custom.hpRatio ?? 1) >= 0.8 - 1e-10)
    api.addBuff({ key: 'himeko:a6', stat: 'critRate', value: 0.15 })
  else api.removeBuff('himeko:a6')
}

function burn(api) {
  const dots = api.enemy().dots
  const count = targetsHit(api)
  let applied = false
  for (let position = 0; position < count; position++) {
    if (api.ctx.foes[position].cfg.burnImmune) continue
    applied = true
    const key = 'himeko:burn:' + position
    const dot = dots.find((d) => d.key === key)
    if (dot) dot.remaining = 2
    else
      dots.push({
        key,
        owner: api.index,
        name: 'Горение',
        remaining: 2,
        position,
        hit: { scaling: 'atk', element: 'Fire', target: 'single', dmgType: 'dot', mult: 0.3 },
      })
  }
  if (applied) api.markDebuff()
}

export const override = erudition({
  patchKit(kit, member) {
    if (member.eidolon >= 6) {
      const ult = skillBySlot(kit, 'ult')
      const [main] = ult.params[levelOf(kit, member, ult) - 1]
      ult.hits.push({ multiplier: main * 0.4, count: 2, target: 'random', dmgType: 'ult' })
    }
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charge = 1
      critical(api)
      if (api.ctx.opts.techniques && !api.ctx.opts.ignoreConditions)
        api.addDebuff({ key: 'himeko:field', stat: 'vuln_Fire', value: 0.1, duration: 2, scope: 'aoe' })
    },
    onDefeat(api) {
      // Only the Ultimate's own kills pay this bonus, on top of the
      // ordinary energy reward. A later Burn tick is a separate action.
      if (api.actor === api.index && api.caster === api.index && api.slot === 'ult')
        api.gainEnergy(api.skillOf('ult').params[1], api.index, { regen: true })
    },
    onHpLoss(api, loss) {
      if (loss.target === api.index) critical(api)
    },
    onBreak(api) {
      const cap = api.skillOf('talent').params[1]
      const extra = api.eidolon >= 4 && api.breaker === api.index && api.entry?.skillId === '100302' ? 1 : 0
      api.custom.charge =
        api.ctx.foes[api.position ?? 0].cfg.elite !== false
          ? cap
          : Math.min(cap, api.custom.charge + 1 + extra)
    },
    bonusAgainst(api, hit, p) {
      let bonus = api.eidolon >= 2 && hpFraction(api, p) <= 0.5 ? 0.15 : 0
      if (
        hit.dmgType === 'skill' &&
        api
          .enemy()
          .dots.some((d) => d.hit?.element === 'Fire' && (d.hit.target === 'aoe' || (d.position ?? 0) === p))
      )
        bonus += 0.2
      return bonus
    },
    onAction(api) {
      if (api.phase === 'before') critical(api)
      else {
        if (api.skill.slot === 'fua' && api.eidolon >= 1)
          api.addBuff({ key: 'himeko:e1', stat: 'spdPct', value: 0.2, duration: 2 })
      }
    },
    onAnyAction(api) {
      // 50% base application chance. Only the optimistic condition scenario
      // assumes success. The first attack cannot benefit from its own burn.
      if (api.actor === api.index && api.isAttack && !api.ctx.opts.ignoreConditions) burn(api)
    },
    onAttackResolved(api) {
      const [mult, cap] = api.skillOf('talent').params
      if (api.custom.charge < cap || (api.actor === api.index && api.skill.slot === 'fua')) return
      api.custom.charge = 0
      followUp(api, mult, [0.2, 0.2, 0.2, 0.4])
    },
  },
})
