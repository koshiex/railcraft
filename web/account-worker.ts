import {
  accountPlan,
  evaluateAccount,
  type AccountResult,
  type SearchOptions,
  type SearchProgress,
} from './account-search'
import { errorText, request, type Catalog, type Inventory, type Preset } from './domain'
import type { Clear, Settings } from './floor'
import { evaluateRepeats, seriesJobs, repeatDefaults } from './floor-series'
import type { Series } from './series'

export type SearchInput = {
  c: Catalog
  file: Inventory
  presets: Preset[]
  settings: Settings
  options: SearchOptions
}
export type SearchResponse = { progress: SearchProgress } | { result: AccountResult } | { error: string }

// No inventory upload. Only a single normalized encounter crosses the wire
// per distinct node, exactly as in the manual comparison.
self.onmessage = async ({ data }: MessageEvent<SearchInput>) => {
  const { c, file, presets, settings, options } = data
  const controller = new AbortController()
  try {
    const search = accountPlan(c, file, presets, settings, options)
    if (!search.plan.pairs.length)
      throw new Error(
        'Не удалось одновременно одеть два отряда. Проверьте занятые слоты, блокировки и закреплённых героев.',
      )
    const result: AccountResult = await evaluateAccount(
      search,
      controller.signal,
      async (job) => {
        const node = await request<Clear>('clear', { profile: job.profile }, controller.signal)
        if (node.model !== c.model) throw new Error('Сервер обновился. Обновите страницу и повторите подбор.')
        return node
      },
      (progress) => self.postMessage({ progress }),
    )
    if (options.stability && settings.attacks) {
      const { shortlist } = result
      const total = seriesJobs(shortlist).length
      const progress = (done: number) =>
        self.postMessage({ progress: { series: true, round: 0, done, total } })
      progress(0)
      try {
        result.samples = await evaluateRepeats(
          shortlist,
          repeatDefaults,
          controller.signal,
          (q) => request<Series>('trials', q, controller.signal),
          progress,
        )
      } catch (error) {
        // Repeats are supplemental. Keep the completed single-fight ranking.
        controller.abort()
        result.sampleError = errorText(error)
      }
    }
    self.postMessage({ result })
  } catch (error) {
    controller.abort()
    self.postMessage({ error: errorText(error) })
  }
}
