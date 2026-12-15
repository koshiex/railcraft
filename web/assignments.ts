import type { Piece } from './domain'

// The heap holds only the next alternative of each explored prefix.
// Score first, then the sum of ranks within buckets, then insertion order.
type Weight = { score: number; rank: number }
type Entry<T> = { value: T; serial: number }
class Queue<T extends Weight> {
  data: Entry<T>[] = []
  serial = 0
  ahead(a: Entry<T>, b: Entry<T>) {
    return a.value.score !== b.value.score
      ? a.value.score > b.value.score
      : a.value.rank !== b.value.rank
        ? a.value.rank < b.value.rank
        : a.serial < b.serial
  }
  push(value: T) {
    const e = { value, serial: this.serial++ }
    let index = this.data.length
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (!this.ahead(e, this.data[parent])) break
      this.data[index] = this.data[parent]
      index = parent
    }
    this.data[index] = e
  }
  pop() {
    const first = this.data[0]
    const last = this.data.pop()
    if (!first || !last) return
    let i = 0
    while (2 * i + 1 < this.data.length) {
      let child = i * 2 + 1
      if (child + 1 < this.data.length && this.ahead(this.data[child + 1], this.data[child])) child++
      if (!this.ahead(this.data[child], last)) break
      this.data[i] = this.data[child]
      i = child
    }
    if (this.data.length) this.data[i] = last
    return first.value
  }
}

export type Option = { piece: Piece; score: number }
export type SlotResult = Weight & { items: Piece[] }
type Branch = Weight & { picks: Option[]; index: number; spentRank: number; subtotal: number }

// Each bucket is sorted by weight. If r players remain, an optimal
// assignment uses at most the first r available items per player. The
// other r-1 players cannot take all r better choices. The same reasoning
// applies within a branch where the first bucket starts at a later index.
export function* assignments(buckets: Option[][]): Generator<SlotResult> {
  if (!buckets.length || buckets.some((b) => !b.length)) return
  const order = buckets.map((_, i) => i).sort((a, b) => buckets[a].length - buckets[b].length)
  function best(taken: Option[], score: number, rank: number, start: number): Weight | undefined {
    if (taken.length === order.length) return { score, rank }
    const bucket = buckets[order[taken.length]]
    let budget = order.length - taken.length
    let winner: Weight | undefined
    for (let i = start; i < bucket.length && budget > 0; i++) {
      const item = bucket[i]
      if (taken.some((x) => x.piece.id === item.piece.id)) continue
      budget--
      taken.push(item)
      const result = best(taken, score + item.score, rank + i, 0)
      taken.pop()
      if (
        result &&
        (!winner ||
          result.score > winner.score ||
          (result.score === winner.score && result.rank < winner.rank))
      )
        winner = result
    }
    return winner
  }
  const queue = new Queue<Branch>()
  function add(picks: Option[], subtotal: number, spentRank: number, index: number) {
    const bucket = buckets[order[picks.length]]
    while (index < bucket.length && picks.some((p) => p.piece.id === bucket[index].piece.id)) index++
    if (index >= bucket.length) return
    const bound = best(picks, subtotal, spentRank, index)
    if (bound) queue.push({ picks, index, subtotal, spentRank, ...bound })
  }
  add([], 0, 0, 0)
  for (let current = queue.pop(); current; current = queue.pop()) {
    const { picks, index, subtotal, spentRank } = current
    add(picks, subtotal, spentRank, index + 1)
    const pick = buckets[order[picks.length]][index]
    const next = [...picks, pick]
    if (next.length === order.length) {
      const items: Piece[] = []
      for (const [j, x] of next.entries()) items[order[j]] = x.piece
      yield { items, score: current.score, rank: current.rank }
    } else add(next, subtotal + pick.score, spentRank + index, 0)
  }
}

export function sequence<T>(iter: Generator<T>) {
  const cache: T[] = []
  return (n: number): T | undefined => {
    while (cache.length <= n) {
      const next = iter.next()
      if (next.done) return
      cache.push(next.value)
    }
    return cache[n]
  }
}
type Allocation = ReturnType<typeof sequence<SlotResult>>
type Point = Weight & { layout: Allocation[]; indices: number[]; cells: SlotResult[]; from: number }

// A layout defines exactly one set class per slot and player. They are
// disjoint, so no equipment vector can be emitted by two layouts. Increase
// coordinates in nondecreasing dimension order to visit each vector once.
export function* outfits(layouts: Iterable<Allocation[]>) {
  const queue = new Queue<Point>()
  function add(layout: Allocation[], indices: number[], from: number) {
    const cells: SlotResult[] = []
    let rank = 0,
      score = 0
    for (const [i, get] of layout.entries()) {
      const row = get(indices[i])
      if (!row) return
      cells.push(row)
      rank += row.rank
      score += row.score
    }
    queue.push({ layout, indices, cells, score, rank, from })
  }
  for (const layout of layouts)
    add(
      layout,
      layout.map(() => 0),
      0,
    )
  for (let point = queue.pop(); point; point = queue.pop()) {
    const { layout, cells, indices, from } = point
    yield cells[0].items.map((_, i) => cells.map((r) => r.items[i]))
    for (let j = from; j < layout.length; j++) add(layout, indices.with(j, indices[j] + 1), j)
  }
}

export function* product<T>(groups: T[][], current: T[] = []): Generator<T[]> {
  if (current.length === groups.length) yield current
  else for (const item of groups[current.length]) yield* product(groups, [...current, item])
}
