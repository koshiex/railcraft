// Story Feixiao (2005010) creates two 20007 battle events, not targetable
// parts of the Ecliptic Inner Beast. They snapshot the caster's SPD.
import { skillInfo } from '../../shared/attacks.js'
import { targetAt } from './targets.js'

// Monster_W2_Feixiao_00_Ability.json, Skill03 creates events at half and full AV.
export function queueFeixiao(st, en, info) {
  const params = skillInfo(200501003).params
  const times = params.slice(3, 5).map((delay) => st.av + (delay * 10000) / en.spdCur)
  info.feixiaoAt = times.map((t) => Math.round(t * 100) / 100)
  en.feixiaoEvents = [...(en.feixiaoEvents ?? []), ...times].sort((a, b) => a - b)
}

export function clearFeixiao(en) {
  delete en.feixiaoEvents
}

export function nextFeixiao(st, ctx) {
  let t = Infinity
  for (let i = 0; i < ctx.enemyCount; i++) {
    const en = targetAt(st, i)
    if (!en.defeat && !en.broken && en.feixiaoEvents?.[0] < t) t = en.feixiaoEvents[0]
  }
  return t
}

export function takeFeixiao(st, ctx) {
  const due = nextFeixiao(st, ctx)
  if (!Number.isFinite(due) || due > st.av + 1e-9) return
  for (let p = 0; p < ctx.enemyCount; p++) {
    const en = targetAt(st, p)
    if (en.defeat || en.broken || en.feixiaoEvents?.[0] !== due) continue
    if (en.feixiaoEvents.length === 1) clearFeixiao(en)
    else en.feixiaoEvents = en.feixiaoEvents.slice(1)
    // SkillP01 uses the Skill03 multiplier and one ModifySPNew(+10) for both hits.
    return {
      p,
      step: {
        id: 200501003,
        feixiao: true,
        reaction: true,
        delay: 1,
        energy: 10,
        hits: 2,
        scale: skillInfo(200501003).params[0],
      },
    }
  }
}
