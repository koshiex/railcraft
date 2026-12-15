import { prepareBuckets, topOutfits, mainValue, SLOTS } from '../shared/inventory.js'
import type { Catalog, Profile, Piece } from './domain'
import { fromInventory, type Inventory } from './domain.ts'
import { coneLevel } from '../shared/progression.js'
import { availableCones, matchingCopy, copyNote, type Variant } from './loadouts.ts'
import { reconcile } from './ownership.ts'

type Slot = Piece['slot']
export type ScanOptions = {
  caves: [string, string]
  planar: string
  mains: Partial<Record<Slot, string[]>>
  pinned: Slot[]
  locked: boolean
  taken: boolean
  minLevel: number
  limit: number
  quality: string
  cones: boolean
  maxLevel?: boolean
}
export const defaults: ScanOptions = {
  caves: ['', ''],
  planar: '',
  mains: {},
  pinned: [],
  locked: false,
  taken: false,
  minLevel: 0,
  limit: 32,
  quality: 'crit',
  cones: false,
}
export function fileEquipment(c: Catalog, p: Profile, slot: number, inventory: Inventory) {
  const { items, occupied, conflicts, remapped, retained } = reconcile(p, slot, inventory)
  const m = fromInventory({ ...inventory, items }, c, p.team[slot])
  const own = m.relics && 'items' in m.relics ? m.relics.items : []
  const piecesBusy = own.some((x) => occupied.has(x.id))
  const incompleteCard = inventory.hoyo?.cards.some((card) => card.id === m.charId && !card.ready)
  const ready = own.length === 6 && !piecesBusy && !conflicts.length && !incompleteCard
  const cone = m.lightcone
  const copy = matchingCopy(m, availableCones(p, slot, inventory.cones))
  const coneBusy = !!cone && !copy && !inventory.configuredCones?.[m.charId]
  return {
    own,
    cone,
    coneBusy,
    piecesBusy,
    incompleteCard,
    conflicts,
    remapped,
    retained,
    member: ready && !coneBusy ? { ...m, coneSource: copy } : undefined,
    withoutCone: ready && coneBusy ? { ...m, lightcone: null, coneSource: undefined } : undefined,
  }
}

export function scorePiece(piece: Piece, c: Catalog, element: string, quality: string) {
  const v = piece.subStats
  const mains = piece.main === 'dmgBonus_' + element ? 'elementDmg' : piece.main
  const val = (k: string) =>
    ((v[k] || 0) + (mains === k ? mainValue(piece.main, piece.level) : 0)) / (c.rolls[k] || 0.04)
  const atk = val('atkPct') * 0.5 + val('atk') * 0.2
  if (quality === 'hp' || quality === 'def')
    return (
      val('critRate') +
      val('critDmg') +
      val(quality + 'Pct') * 0.65 +
      val(quality) * 0.2 +
      val('spd') * 0.6 +
      val('elementDmg') * 0.8
    )
  if (quality === 'dot')
    return (
      val('atkPct') +
      val('atk') * 0.3 +
      val('effectHitRate') * 0.9 +
      val('spd') * 0.8 +
      val('elementDmg') * 0.8
    )
  if (quality === 'crit')
    return val('critRate') + val('critDmg') + atk + val('spd') * 0.6 + val('elementDmg') * 0.8
  if (quality === 'break') return val('breakEffect') + val('spd') + atk / 2
  return val('spd') + val('energyRegen') + val('effectHitRate') * 0.3
}

export function scanCandidates(
  c: Catalog,
  p: Profile,
  slot: number,
  source: Piece[] | Inventory,
  o: ScanOptions,
  extras: Variant[],
  owned: Inventory['cones'] = Array.isArray(source) ? [] : source.cones,
) {
  const m = p.team[slot]
  const element = c.characters.find((h) => h.id === m.charId)!.element
  const { items: pool, occupied, conflicts } = reconcile(p, slot, source)
  const current =
    m.relics && 'items' in m.relics ? new Set(m.relics.items.map((piece) => piece.id)) : undefined
  const sets: Record<string, number> = {}
  for (const id of [...o.caves, o.planar]) if (id) sets[id] = (sets[id] || 0) + 2
  const copy = o.cones
    ? matchingCopy(m, availableCones(p, slot, owned), {
        locked: o.locked,
        borrow: o.taken,
        maxLevel: o.maxLevel,
      })
    : undefined
  const currentAvailable = !o.cones || !m.lightcone || !!copy
  const cones = extras.length + Number(currentAvailable)
  const limit = Math.min(o.limit, cones ? Math.floor(1024 / cones) : 0)
  const buckets = prepareBuckets(conflicts.length ? [] : pool, {
    charId: m.charId,
    includeLocked: o.locked,
    includeEquipped: o.taken,
    filter: (item) => {
      if (item.level < o.minLevel || occupied.has(item.id)) return false
      if (o.pinned.includes(item.slot) && item.owner !== m.charId) return false
      const mains = o.mains[item.slot]
      return !mains?.length || mains.includes(item.main)
    },
    score: o.quality === 'equipped' ? undefined : (piece) => scorePiece(piece, c, element, o.quality),
  })
  const chosen = topOutfits(buckets, {
    sets,
    limit: Math.max(1, limit),
    exclude: extras.length ? undefined : current,
  })
  const options: Variant[] = currentAvailable
    ? [
        {
          m: copy ? { ...m, coneSource: copy } : m,
          label: extras.length
            ? m.lightcone
              ? 'Текущий конус · ' + coneLevel(m.lightcone)
              : 'Без конуса'
            : '',
          note: copy && m.lightcone ? copyNote(c, copy, m.lightcone) : undefined,
        },
        ...extras,
      ]
    : extras
  // Even a single outfit may exceed the simulation budget on very large accounts.
  const shortlist = chosen.variants.slice(0, limit)
  const variants = shortlist.flatMap((pieces, i) => {
    const sameOutfit = current && pieces.every((piece) => current.has(piece.id))
    return (sameOutfit ? extras : options).map((v) => ({
      ...v,
      m: { ...v.m, relics: { items: pieces } },
      label: 'Комплект ' + (i + 1) + (v.label ? ' · ' + v.label : ''),
    }))
  })
  return {
    ...chosen,
    pool: {
      slots: SLOTS.map((s) => buckets[s]),
      required: sets,
      limit: limit ? o.limit : 0,
      current: currentAvailable ? current : undefined,
      total: chosen.total,
    },
    choices: options,
    conflicts,
    variants,
    shortlist: shortlist.length,
    truncated: chosen.truncated || chosen.variants.length > shortlist.length,
    cones,
    currentAvailable,
  }
}
export { type Goals, meets } from './sheets.ts'
