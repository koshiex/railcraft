// Bounded, declarative priorities shared by the editor, API and engine.
// Imported profiles contain only data, never executable expressions.
export const maxSteps = 64
export function sequenceSteps(sequence) {
  return sequence.match(/A\+{0,3}|E/g) ?? []
}
export function validSequence(sequence, stages) {
  if (!sequence || sequence.length > maxSteps * (stages ? 4 : 1)) return false
  if (!stages) return /^[AE]+$/.test(sequence)
  const steps = sequenceSteps(sequence)
  return steps.length <= maxSteps && steps.join('') === sequence
}

export const conditions = {
  minSP: { label: 'Очков навыков не меньше', max: 10, start: 3 },
  turn: { label: 'Номер хода героя равен', max: 100, start: 1 },
  noBuff: { label: 'У цели нет моего временного усиления', max: 0, start: 0 },
  broken: { label: 'Стойкость уже пробита', max: 0, start: 0 },
  toughness: { label: 'Суммарная стойкость не больше', max: 9000, start: 30 },
  energy: { label: 'Энергия или ресурс до ульты, не более %', max: 100, start: 50 },
  ownHP: { label: 'HP героя не выше, %', max: 100, start: 50 },
  allyHP: { label: 'У кого-то в отряде HP не выше, %', max: 100, start: 50 },
  av: { label: 'С начала боя прошло не больше AV', max: 1050, start: 150 },
}

export function priorityAction(st, ctx, i, cost) {
  const m = ctx.members[i]
  const actor = st.units[i]
  const broken = st.enemy.broken || ctx.enemyCfg.alwaysBroken
  const low = (member, value) => (st.custom[member.charId]?.hpRatio ?? 1) * 100 <= value + 1e-8
  for (const rule of m.policy.rules || []) {
    const { when, value, action } = rule
    let match
    switch (when) {
      case 'minSP':
        match = st.sp >= value
        break
      case 'turn':
        match = actor.turns === value
        break
      case 'noBuff':
        match = !st.units[m.allyTarget].buffs.some(
          (b) => b.src === i && b.remaining != null && b.stacks > 0 && b.value > 0,
        )
        break
      case 'broken':
        match = broken
        break
      case 'toughness':
        match = !broken && st.enemy.toughness / 3 <= value + 1e-8
        break
      case 'energy':
        match = actor.energy * 100 <= cost * value + 1e-8
        break
      case 'ownHP':
        match = low(m, value)
        break
      case 'allyHP':
        match = ctx.members.some((t) => low(t, value))
        break
      case 'av':
        match = st.av <= value + 1e-8
        break
    }
    if (match) return action
  }
  return m.policy.fallback ?? 'A'
}
