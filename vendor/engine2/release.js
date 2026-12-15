// Numeric release deltas relative to the unmodified data.gen.js, not a complete
// ruleset. Source and independent re-check in tools/verify-data.mjs.
export const release = '4.7'
const ahaCrit = [0.2, 0.22, 0.24, 0.26, 0.28, 0.3, 0.325, 0.35, 0.375, 0.4, 0.42, 0.44, 0.46, 0.48, 0.5]
const elationTrailblazer = [
  [0.2, 2, 0.2],
  [0.3, 3, 0.2],
]
const skills = {
  150129: [
    [0.15, 10, 1, 8, 0.5],
    [0.2, 10, 1, 12, 1.2],
  ],
  150229: [
    [0.2, 12, 0, 10],
    [0.4, 30, 0, 10],
  ],
  150529: [
    [0.75, 0.1, 60, 480],
    [1.5, 0.24, 240, 480],
  ],
  151103: (rows) => rows.map((row) => row.with(4, 0.2)),
  151104: (rows) => rows.map((row, i) => [...row.with(8, ahaCrit[i]), 10]),
  151129: [
    [0.1, 0.3, 0.12],
    [0.1, 0.6, 0.2],
  ],
  800929: elationTrailblazer,
  801029: elationTrailblazer,
}
export function withRelease(data) {
  const characters = { ...data.characters }
  for (const [id, patch] of Object.entries(skills)) {
    const key = id.slice(0, 4)
    const ch = characters[key]
    characters[key] = {
      ...ch,
      skills: ch.skills.map((s) =>
        s.id === id ? { ...s, params: typeof patch === 'function' ? patch(s.params) : patch } : s,
      ),
    }
  }
  const welt = characters['1004']
  characters['1004'] = {
    ...welt,
    traceStats: { effectHitRate: 0.28, dmgBonus_Imaginary: 0.144, effectRes: 0.1 },
  }
  const cone = data.lightcones['23065']
  const updated = { ...cone, params: cone.params.map((row) => row.with(2, 1)) }
  const asc = data.relicSets['330']
  const relicSets = {
    ...data.relicSets,
    330: { ...asc, set2: { ...asc.set2, params: asc.set2.params.with(2, 0.18) } },
  }
  return { ...data, characters, lightcones: { ...data.lightcones, 23065: updated }, relicSets, release }
}
