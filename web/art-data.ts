import names from './art-data.titles.json' with { type: 'json' }

// Local names are assigned by tools/collect-art.mjs using StarRailRes's icon fields.
// The source includes exceptions, notably for Remembrance Trailblazer and Castorice.
export function pathArt(id: string) {
  if (/^[A-Z][a-z]+$/.test(id)) return '/art/path/' + id + '.png'
}

export function coneArt(id: string) {
  return /^\d{5}$/.test(id) ? `/art/cone/${id}.png` : undefined
}

export function relicArt(id: string, slot?: string) {
  if (!/^[13]\d{2}$/.test(id)) return
  if (slot === undefined) return `/art/relic/${id}.png`
  const valid = id.startsWith('1') ? ['head', 'hands', 'body', 'feet'] : ['sphere', 'rope']
  if (valid.includes(slot)) return `/art/relic/${id}-${slot}.png`
}

const titles: Record<string, Record<string, string>> = names
export function skillTitle(id: string, skill: string): string | undefined {
  if (Object.hasOwn(titles, id) && Object.hasOwn(titles[id], skill)) return titles[id][skill]
}

export function skillArt(id: string, skill: string) {
  if (skillTitle(id, skill)) return `/art/skill/${id}-${skill}.png`
}
