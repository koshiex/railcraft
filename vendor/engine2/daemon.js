// Monster_XP_Elite01_02. AIFlag advances once per skill, not per turn.
// A counter can break the daemon between the first and second actions.
import { all, bounce, charge, rest } from '../../shared/moves.js'
import { skillInfo } from '../../shared/attacks.js'
import { absorbCorroded } from './corrosion.js'

const volley = bounce(403301002, 5)
const feed = rest(403301003)
const failed = rest(403301007)
const prepare = charge(403301004)
const surge = all(403301005)
const maximum = () => skillInfo(403301006).params[0]

export function daemonPlan(en) {
  // Charging removes OneMorePerTurn until the surge. If interrupted, the
  // complete charge survives but must be readied again after recovery.
  if (en.daemonFlag === 5) return [surge]
  if (en.daemonRestart) return [prepare]
  return [feed, prepare]
}
export function daemonStep(en, index) {
  switch (en.daemonFlag ?? 1) {
    case 1:
      en.daemonFlag = 2
      return 403301001
    case 2:
      en.daemonFlag = 3
      return volley
    case 3:
      en.daemonFlag = 4
      return feed
    case 4:
      if (en.filth === maximum()) {
        if (!index && !en.daemonRestart) return 403301001
        delete en.daemonRestart
        en.daemonFlag = 5
        return prepare
      }
      en.daemonFlag = 3
      return volley
    default:
      en.daemonFlag = 3
      return surge
  }
}
export function absorbFilth(ctx, st, en, move) {
  if (move !== feed) return move
  // Consume all victims, including any beyond the remaining charge capacity.
  const absorbed = absorbCorroded(ctx, st)
  en.filth = Math.min(maximum(), (en.filth ?? 0) + absorbed)
  if (absorbed) return { ...feed, absorbed }
  const [value, remaining] = skillInfo(failed.id).params
  // Self-applied. Do not award a teammate an on-debuff proc.
  const key = 'daemon:failed'
  const effect = {
    key,
    stat: 'defShred',
    value,
    remaining,
    stacks: 1,
    local: true,
    appliedIn: en.turns,
    label: 'Неудачное поглощение',
  }
  const old = en.debuffs.find((b) => b.key === key)
  if (old) Object.assign(old, effect)
  else en.debuffs.push(effect)
  st.shared.localModifiers = true
  return { ...failed, absorbed: 0 }
}
export function filthReceipt(en, move, info) {
  if (move.absorbed != null) info.absorbed = move.absorbed
  if (move.absorbed != null || move === prepare || move === surge) info.filth = en.filth ?? 0
  if (move === surge) delete en.filth
}
export function breakDaemon(en) {
  if (en.filth !== maximum()) return
  if (en.daemonFlag === 5) en.daemonRestart = true
  en.daemonFlag = 4
}
