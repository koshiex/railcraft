import { request, type Profile } from './domain'
import type { Bases } from './sheets'
import type { Limits, Screened } from './screen'
import type { scanCandidates } from './scan'

export async function prefilter(
  profile: Profile,
  slot: number,
  scan: ReturnType<typeof scanCandidates>,
  limits: Limits,
  signal: AbortSignal,
  progress: (n: number) => void,
): Promise<Screened> {
  const cones = scan.choices.map((x) => x.m.lightcone)
  let bases: Bases | undefined
  for (let i = 0; i < cones.length; i += 128) {
    signal.throwIfAborted()
    const part = await request<Bases>('bases', { profile, slot, cones: cones.slice(i, i + 128) }, signal)
    if (!bases) bases = part
    else bases.seeds.push(...part.seeds)
  }
  signal.throwIfAborted()
  const worker = new Worker(new URL('./screen-worker.ts', import.meta.url), { type: 'module' })
  let abort: () => void
  try {
    return await new Promise<Screened>((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      worker.onerror = worker.onmessageerror = () =>
        reject(new Error('Не удалось проверить пороги в браузере. Обновите страницу и повторите подбор.'))
      worker.onmessage = ({ data }) => {
        if (data.result) resolve(data.result)
        else progress(data.checked)
      }
      worker.postMessage({ pool: scan.pool, bases, limits })
    })
  } finally {
    worker.terminate()
    signal.removeEventListener('abort', abort!)
  }
}
