// engine2/search.js —— 自动排轴（beam search）
// 决策点：每个角色回合（可选动作 × 是否插入 ultMode=auto 角色的终结技）。
// 评估 = 已造成伤害 + 启发式（剩余战技点价值 + 各角色能量进度 × 终结技估计伤害）。
// 另外把「纯战技优先」「纯普攻」两条基线轨迹与 beam 结果比较取最大，保证不劣于基线。
import {
  buildContext,
  initialState,
  startBattle,
  advance,
  applyDecision,
  actionCandidates,
  ultReady,
  cloneState,
  buildResult,
  ultProgress,
} from './sim.js'
import { atVolley, combatView } from './elimination.js'
import { fieldProgress } from './reinforcements.js'
import { compareOutcomes, spentCycles, cycleEnd } from '../../shared/objective.js'

function score(st) {
  return st.field ? fieldProgress(st) : (st.shared.hpDamage ?? st.dmg)
}
function better(a, b) {
  return (
    compareOutcomes(
      a.reachedAt,
      b.reachedAt,
      score(a),
      score(b),
      spentCycles(a.reachedAt, a.transition, atVolley(a, a.reachedAt)),
      spentCycles(b.reachedAt, b.transition, atVolley(b, b.reachedAt)),
    ) < 0
  )
}

// 资源（战技点、终结技进度）只在剩余时间内有价值：最后一轮内按剩余 AV 线性衰减到 0，
// 否则 beam 会在战斗末段偏好“攒点/攒能量”的状态（这些资源在战斗结束时不产生伤害）。
function horizon(st, ctx) {
  return st.transition ? cycleEnd(ctx.battle.cycles - 1, st.transition) : ctx.totalAV
}
function resourceWeight(st, ctx) {
  var left = horizon(st, ctx) - (st.av || 0)
  var span = Math.max(1, ctx.battle.avPerCycle || 100)
  return Math.max(0, Math.min(1, left / span))
}
function heuristic(st, ctx) {
  if (st.done) return score(st)
  var w = resourceWeight(st, ctx)
  var h = score(st) + st.sp * ctx.spValue * w
  if (st.echo && st.echo.nextAv <= horizon(st, ctx)) {
    const alive = st.field?.slots
    const mean = alive?.length
      ? alive.reduce((sum, p) => sum + ctx.allAmounts[p], 0) / alive.length
      : ctx.echo.mean
    h += mean * st.echo.charge
  }
  for (var i = 0; i < ctx.members.length; i++) {
    var m = ctx.members[i]
    h += ultProgress(st, ctx, i) * m.est.ult * 0.8 * w
  }
  return h
}

// Only compute a full combat key for cheap-key collisions. The action log and
// rotation text are output only. Timers, durations, previous skill counts,
// resource fractions, auras, debuffs and override state can affect later turns.
function combatKey(st) {
  return JSON.stringify([
    st.pending.unit,
    st.field,
    st.transition,
    st.echo,
    st.reachedAt,
    st.byType,
    st.custom,
    st.shared,
    st.auras,
    st.timers,
    st.enemy,
    st.units.map(({ rot: _rot, ...unit }) => unit),
  ])
}
function duplicate(seen, st) {
  const key = [st.dmg, st.sp, st.av, st.enemy.toughness, ...st.units.map((u) => u.energy)].join('|')
  let entry = seen.get(key)
  if (!entry) {
    seen.set(key, st)
    return false
  }
  if (!(entry instanceof Set)) {
    entry = new Set([combatKey(entry)])
    seen.set(key, entry)
  }
  const full = combatKey(st)
  if (entry.has(full)) return true
  entry.add(full)
  return false
}

// 贪心/固定策略跑一遍（每个决策点取第一个选项）
export function runGreedy(ctx) {
  var st = advance(startBattle(initialState(ctx), ctx), ctx)
  var guard = 0
  while (!st.done && guard++ < 5000) {
    applyDecision(st, ctx, st.pending.options[0])
    advance(st, ctx)
  }
  if (!st.done) throw new Error('Превышен предел решений в бою.')
  return st
}

export function beamSearch(ctx, beamWidth) {
  var W = Math.max(1, beamWidth || 24)
  var start = advance(startBattle(initialState(ctx), ctx), ctx)
  var frontier = [start]
  let best = null,
    finishedCount = 0
  function finish(st) {
    finishedCount++
    if (!best || better(st, best)) best = st
  }
  var steps = 0,
    expanded = 0
  while (frontier.length && steps++ < 2000) {
    var next = []
    var seen = new Map()
    for (var f = 0; f < frontier.length; f++) {
      var s = frontier[f]
      if (s.done) {
        finish(s)
        continue
      }
      var opts = s.pending.options
      for (var k = 0; k < opts.length; k++) {
        var c = k === opts.length - 1 ? s : cloneState(s) // 最后一个分支复用原状态，少一次拷贝
        applyDecision(c, ctx, opts[k])
        advance(c, ctx)
        expanded++
        if (c.done) {
          finish(c)
          continue
        }
        if (duplicate(seen, c)) continue
        c._h = heuristic(c, ctx)
        next.push(c)
      }
    }
    next.sort((a, b) => compareOutcomes(a.reachedAt, b.reachedAt, a._h, b._h))
    frontier = next.slice(0, W)
  }
  if (frontier.length || !best) throw new Error('Превышен предел поиска ротации.')
  return { best, expanded, finishedCount }
}

function needsSearch(ctx) {
  return ctx.members.some(function (m) {
    return m.policy.mode === 'auto' || m.policy.ultMode === 'auto' || !!m.hooks.actions
  })
}

// Compare static priorities for the automatic slots. Generating SP with
// one unit may enable more valuable actions than four simultaneous spenders.
// Keep the same choice during a replay, even if a roll changes available SP.
export function fixedPolicy(policy, priority) {
  const mode = priority === 'A' ? 'basicOnly' : priority === 'E' ? 'skillFirst' : policy.mode
  return { ...policy, mode, ultMode: policy.ultMode === 'auto' ? 'asap' : policy.ultMode }
}
function baselineCtx(ctx, priorities) {
  return {
    ...ctx,
    members: ctx.members.map((m, i) => ({ ...m, policy: fixedPolicy(m.policy, priorities[i]) })),
  }
}
// The fixed policies differ only when choosing this actor's next action.
// Retain a common prefix while the first legal actions agree (e.g. no
// SP, an enhanced form or a forced basic). Split before an intervening Q
// that might change the options. At most four binary splits per path.
function sameAction(a, b) {
  return (
    a.code === b.code &&
    a.slot === b.slot &&
    a.spCost === b.spCost &&
    a.run === b.run &&
    a.followUps === b.followUps &&
    a.onUse === b.onUse
  )
}
function runPriorities(rows) {
  let steps = 0
  function visit(st, group) {
    const first = group[0]
    const ctx = first.ctx
    while (!st.done) {
      if (st.steps >= 5000) throw new Error('Превышен предел решений в бою.')
      const { unit, options } = st.pending
      const opt = options[0]
      const alternate = group.find((p) => p.priorities[unit] !== first.priorities[unit])
      if (alternate) {
        const other = combatView(st, alternate.ctx)
        const action = actionCandidates(st, other, unit)[0]
        if (
          !sameAction(opt.action, action) ||
          (!st.shared.resurging &&
            other.members.some((m) => m.policy.ultMode === 'asap' && ultReady(st, other, m.idx)))
        ) {
          const diverged = group.filter((p) => p.priorities[unit] === alternate.priorities[unit])
          group = group.filter((p) => p.priorities[unit] === first.priorities[unit])
          const copy = cloneState(st)
          applyDecision(copy, alternate.ctx, { action, ults: [] })
          steps++
          visit(advance(copy, alternate.ctx), diverged)
        }
      }
      applyDecision(st, ctx, opt)
      steps++
      advance(st, ctx)
    }
    for (const row of group) row.result = st
  }
  // Elation can choose actions from a timer, even at AV 0, without a
  // pending decision. Split those policies before any opening effects.
  const hidden = rows[0].ctx.members.filter((m) => m.ch.path === 'Elation').map((m) => m.idx)
  const groups = Map.groupBy(rows, (row) => hidden.map((i) => row.priorities[i]).join(','))
  for (const group of groups.values()) {
    const start = group[0].ctx
    visit(advance(startBattle(initialState(start), start), start), group)
  }
  return steps
}
function checkPriorities(ctx, best, info) {
  const auto = ctx.members.filter((m) => m.policy.mode === 'auto')
  const n = 2 ** auto.length
  const rows = Array.from({ length: n }, (_, k) => {
    const mask = k === 0 ? n - 1 : k - 1
    const priorities = ctx.members.map(() => null)
    for (const [j, m] of auto.entries()) priorities[m.idx] = mask & (1 << j) ? 'E' : 'A'
    return { priorities, ctx: baselineCtx(ctx, priorities) }
  })
  const steps = runPriorities(rows)
  if (auto.length) {
    info.fixedPriorities = n
    info.prioritySteps = steps
  }
  for (const [k, { priorities, result }] of rows.entries()) {
    const mode = k === 0 ? 'skillFirst' : k === 1 ? 'basicOnly' : 'mixed'
    if (k < 2) info['baseline_' + mode] = Math.round(result.dmg)
    if (better(result, best)) {
      best = result
      info.strategy = 'baseline:' + mode
      info.priorities = priorities
    }
  }
  if (n === 1) info.baseline_basicOnly = info.baseline_skillFirst
  return best
}

export function simulateWith(data, config, overrides) {
  var t0 = Date.now()
  var ctx = buildContext(data, config, overrides)
  var extra = []
  var best,
    info = {}
  if (needsSearch(ctx)) {
    var r = beamSearch(ctx, (config.options || {}).beamWidth)
    best = r.best
    info.expanded = r.expanded
    info.strategy = 'beam'
    // ultMode=auto 时，beam 的终结技决策只发生在角色回合；再以「终结技 asap」跑一遍 beam 取较优
    if (
      ctx.members.some(function (m) {
        return m.policy.ultMode === 'auto'
      })
    ) {
      var ac = Object.assign({}, ctx)
      ac.members = ctx.members.map(function (m) {
        return Object.assign({}, m, {
          policy: Object.assign({}, m.policy, {
            ultMode: m.policy.ultMode === 'auto' ? 'asap' : m.policy.ultMode,
          }),
        })
      })
      var r2 = beamSearch(ac, (config.options || {}).beamWidth)
      info.expanded += r2.expanded
      info.beam_ultAsap = Math.round(r2.best.dmg)
      if (better(r2.best, best)) {
        best = r2.best
        info.strategy = 'beam(ult asap)'
      }
    }
    best = checkPriorities(ctx, best, info)
  } else {
    best = runGreedy(ctx)
    info.strategy = 'fixed'
  }
  var res = buildResult(best, ctx, extra)
  if (ctx.opts.recordPlan) {
    res.plan = ctx.members.map(() => [])
    for (let n = best.plan; n; n = n.previous) res.plan[n.i].push({ code: n.code, ults: n.ults })
    for (const choices of res.plan) choices.reverse()
  }
  info.ms = Date.now() - t0
  res.search = info
  return res
}
