// 2022010, Monster_W2_Abomi01_00. At lethal HP a soldier enters Limbo
// before normal death rewards can be assigned. This isn't a new spawn:
// preserve the clock, overkill ledger and progress on the same slot.
import { skillInfo } from '../../shared/attacks.js'
import { hpLost } from './enemy-health.js'
import { targetAt, extraState } from './targets.js'

export function reviveSoldiers(st, ctx, batch, refreshSpeed, finishEvent) {
  const [fraction, , haste] = skillInfo(202201002).params
  const remaining = []
  for (const event of batch) {
    const p = event.position
    const foe = ctx.foes[p]
    const en = targetAt(st, p)
    if (foe.cfg.attackId !== 2022010 || en.reborn || en.rebirthRemoved) {
      remaining.push(event)
      continue
    }
    en.reborn = true
    const hp = foe.cfg.maxHp
    const healed = Math.min(hp * fraction, hp - (en.debt ?? 0))
    const excess = Math.max(0, hpLost(en) - hp)
    en.offset = (en.offset ?? 0) + excess
    en.healed = (en.healed ?? 0) + healed
    delete en.defeat
    en.broken = false
    en.toughness = foe.total
    en.triggers = []
    en.debuffs = en.debuffs.filter((b) => b.persist)
    st.enemy.dots = st.enemy.dots.filter((d) => (d.position ?? d.hit?.position ?? 0) !== p)
    const extra = extraState(st, p)
    extra.exo = 0
    delete extra.breakControl
    delete extra.skipFrozenTurn
    delete extra.skipControlledTurn
    en.maraHaste = haste
    refreshSpeed(st, ctx, p)
    // A lethal tick at turn start has already consumed that interval.
    if (en.inTurn && en.nextAv <= st.av + 1e-9) en.nextAv = st.av + 10000 / en.spdCur
    en.inTurn = false
    finishEvent(st, ctx, {
      av: st.av,
      position: p,
      action: 'rebirth',
      actor: foe.cfg.name,
      charId: null,
      damage: 0,
      hits: [],
      skillName: skillInfo(202201002).name,
      rebirth: { healed, haste, spd: en.spdCur, overkill: event.entry.defeat.overkill },
    })
  }
  if (remaining.length !== batch.length) {
    const gone = remaining.map((e) => e.position)
    for (const e of remaining) e.defeated = gone
  }
  return remaining
}
