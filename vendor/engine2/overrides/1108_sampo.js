// https://www.prydwen.gg/star-rail/characters/sampo
// https://honkai-star-rail.fandom.com/wiki/Sampo
import { skillBySlot } from './_util.js'
import { aimedSkill } from '../bounces.js'
import { afflicted, apply, detonate, lands, matching, prepare } from './_dot.js'

function shear(api, position, hits = 1, spread = false) {
  const [base, amount, turns, cap] = api.skillOf('talent').params
  const wind = matching(api, 'Wind', position)
  const current = wind.find((d) => d.owner === api.index && !d.key.startsWith('break:'))
  // Each hit has its own roll, including a refresh at the stack cap.
  let gained = 0
  for (let i = 0; i < hits; i++) {
    if (lands(api, spread ? 'Сампо · Выветривание E2' : 'Сампо · Выветривание', spread ? 1 : base, position))
      gained++
  }
  const stacks = Math.min(cap, (current?.stacks || 0) + gained)
  if (gained)
    apply(api, 'Wind', position, (amount + (api.eidolon >= 6 ? 0.15 : 0)) * stacks, turns + 1, { stacks })
  // The existing five-stack condition for E4 is independent of the roll.
  if (spread || api.eidolon < 4 || api.skill.slot !== 'skill') return
  const others = wind.reduce((total, d) => total + (d === current ? 0 : d.stacks || 1), 0)
  const arcana = api.state.custom['1307']?.arcana?.[position] ?? 0
  if (stacks + others + arcana >= 5) {
    const ratios = []
    ratios[position] = 0.08
    detonate(api, ratios, 'Wind')
  }
}

export const override = {
  patchKit(kit, member) {
    prepare(kit)
    const skill = skillBySlot(kit, 'skill')
    const count = member.eidolon >= 1 ? 6 : 5
    skill.energyGain *= count
    skill.toughness.random = (count - 1) * 15
    for (const row of skill.params) row[0] = count - 1
    return kit
  },
  hooks: {
    resolveCast(api) {
      if ((api.state.rng || api.ctx.enemyCfg.defeatAll) && api.skill.slot === 'skill')
        return aimedSkill(api.skill)
    },
    onBattleStart(api) {
      if (api.ctx.opts.techniques) api.advance(api.skillOf('technique').params[2], 'enemy', 'all')
    },
    onDefeat(api) {
      if (api.eidolon < 2 || !afflicted(api, 'Wind', api.position)) return
      for (let p = 0; p < api.ctx.enemyCount; p++) {
        if (!api.defeated.includes(p)) shear(api, p, 1, true)
      }
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const { slot, params } = api.skill
      if (slot === 'basic') shear(api, 0, 3)
      if (slot === 'skill') {
        // Read the receipt after the skill. A lethal bounce can change
        // the next target, and a break or an Echo is not another attempt.
        if (api.state.rng || api.ctx.enemyCfg.defeatAll) {
          const hits = api.entry.hits.filter((h) => h.charId === api.member.charId && h.type === 'skill')
          for (const [i, hit] of hits.entries()) {
            const choices = hit.positions
            shear(api, choices ? choices[i % choices.length] : (hit.position ?? 0))
          }
        } else for (let i = 0; i <= params[0]; i++) shear(api, i % api.ctx.enemyCount)
      }
      if (slot === 'ult') {
        for (let i = 0; i < api.ctx.enemyCount; i++) shear(api, i, 4)
        for (let p = 0; p < api.ctx.enemyCount; p++)
          if (lands(api, 'Сампо · уязвимость к периодическому урону', params[3], p))
            api.addDebuff({ key: 'sampo:dot', stat: 'vuln_dot', value: params[1], duration: params[2] }, p)
        api.gainEnergy(10, api.index, { regen: true })
      }
    },
  },
}
