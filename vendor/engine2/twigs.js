// Xuanlu_00/01/02, phase I. Each of the two branch limits refers
// to a living species, not to a placement in the original formation.
import { all } from '../../shared/moves.js'
import { uniform } from './random.js'
import { counterSkill } from './targets.js'

export const branchType = (step) => (step.id === 202401001 ? 2022070 : 2022080)
export function twigPlan(st, ctx, plan) {
  const first = plan[0]
  if (first.grow && st.enemy.leafTurns) return [202208003]
  if (first.summon === 'branches' && ctx.foes.filter((f) => f.cfg.attackId === branchType(first)).length >= 2)
    return [all(202401006), ...plan.slice(1)]
  return plan
}
export function outrageBasic(api, skill) {
  const { ctx, state } = api
  // Use a rotating target in the deterministic report. The Monte Carlo
  // model rolls the target independently from enemy aggro and crit rolls.
  const n = ctx.enemyCount
  let target = 0
  if (n > 1) {
    if (state.rng) target = Math.floor(uniform(state, 'outrage:' + api.member.charId) * n)
    else {
      target = (api.custom.nextOutrage ?? 0) % n
      api.custom.nextOutrage = target + 1
    }
  }
  return counterSkill(api, skill, target)
}
