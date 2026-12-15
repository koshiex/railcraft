// Independent deterministic streams per mechanic. A different number of
// critical hits must not shift the next tile draw, SP refund, etc.
function mix(x) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return (x ^ (x >>> 16)) >>> 0
}
export function randomState(seed, index) {
  return { seed: mix(seed ^ Math.imul(index + 1, 0x9e3779b9)), streams: {} }
}
export function uniform(st, channel) {
  const { streams, seed } = st.rng
  let n = streams[channel]
  if (n === undefined) {
    n = seed
    for (let i = 0; i < channel.length; i++) n = Math.imul(n ^ channel.charCodeAt(i), 16777619)
    n = mix(n)
  }
  streams[channel] = (n + 0x9e3779b9) >>> 0
  return mix(streams[channel]) / 4294967296
}
export function roll(st, channel, chance) {
  return chance >= 1 || (chance > 0 && uniform(st, channel) < chance)
}
// https://honkai-star-rail.fandom.com/wiki/Effect_Hit_Rate
// Apply the cap only after both resistances. A fixed chance bypasses this calculation.
export function effectChance(base, ehr, res, control = 0, down = 0) {
  return Math.min(1, Math.max(0, base * (1 + ehr) * (1 - res + down) * (1 - control)))
}
export function check(api, kind, chance, entry = api.entry) {
  if (!api.state.rng) return true
  const success = roll(api.state, kind, chance)
  if (entry && api.ctx.opts.details) (entry.checks ??= []).push({ kind, chance, success })
  return success
}
export function debuff(api, kind, base, control = false, entry, position = 0) {
  const enemy = api.ctx.foes[position].cfg
  const resist =
    control === 'burn'
      ? Number(!!enemy.burnImmune)
      : control
        ? (enemy.statusRes?.[control] ?? enemy.controlRes ?? 0)
        : 0
  // Expected-value runs assume an available effect lands. A genuine
  // immunity remains an immunity even without Monte Carlo.
  if (!api.state.rng) return resist < 1
  const down = api
    .enemy(position)
    .debuffs.reduce((n, b) => n + (b.stat === 'effectResDown' ? b.value * (b.stacks ?? 1) : 0), 0)
  const chance = effectChance(base, api.stats().effectHitRate, enemy.effectRes ?? 0, resist, down)
  return check(api, kind, chance, entry)
}
export function scoredCrit(api) {
  if (api.ctx.opts.critMode === 'never') return false
  if (api.ctx.opts.critMode === 'always') return true
  return api.entry.hits.some(
    (h) =>
      h.charId === api.member.charId &&
      (api.state.rng ? h.factors?.chance === 1 || h.factors?.critCount > 0 : h.factors?.chance > 0),
  )
}
export function sampleHit(st, ctx, owner, result, amount) {
  const f = result.factors
  if (
    !st.rng ||
    ctx.opts.critMode !== 'expected' ||
    !f ||
    f.critCount != null ||
    !f.chance ||
    f.chance >= 1 ||
    !amount
  )
    return amount
  const count = f.critWeights?.length ?? Math.max(1, Math.round(f.rolls))
  const channel = 'crit:' + ctx.members[owner].charId
  if (result.basePortions) result.portions = result.basePortions
  const shares = result.separateCrit ? result.portions : null
  let hits = 0,
    weight = 0
  for (let i = 0; i < count; i++) {
    if (!roll(st, channel, f.critRates?.[i] ?? f.chance)) continue
    hits++
    const portion = f.critWeights?.[i] ?? 1 / count
    const gain = portion * (f.critDamages?.[i] ?? f.critDmg)
    weight += gain
    if (shares) shares[i % shares.length] += gain
  }
  const expected = f.crit
  f.crit = 1 + weight
  if (shares) for (let j = 0; j < shares.length; j++) shares[j] /= f.crit
  f.critCount = hits
  const ratio = f.crit / expected
  result.per *= ratio
  result.total = amount * ratio
  return result.total
}
