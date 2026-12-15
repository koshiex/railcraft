import { Worker } from 'node:worker_threads'
import { availableParallelism } from 'node:os'

export const problem = (status, message) => Object.assign(new Error(message), { status })

// Each worker owns one immutable data snapshot and executes one CPU job at a time.
export class Pool {
  constructor({
    size = Math.max(1, Math.min(3, availableParallelism() - 1)),
    maxPending = 12,
    timeout = 45000,
  } = {}) {
    this.timeout = timeout
    this.maxPending = maxPending
    this.pending = []
    this.lanes = Array.from({ length: size }, () => ({ worker: null, job: null }))
    this.closed = false
  }
  run(operation, payload, signal) {
    if (this.closed || this.pending.length >= this.maxPending)
      return Promise.reject(problem(503, 'Очередь заполнена. Повторите запрос позже.'))
    return new Promise((resolve, reject) => {
      const job = { operation, payload, resolve, reject, signal }
      const abort = () => {
        const error = problem(499, 'Запрос отменён.')
        const index = this.pending.indexOf(job)
        if (index >= 0) this.pending.splice(index, 1)
        const lane = this.lanes.find((l) => l.job === job)
        if (lane) this.finish(lane, error)
        else reject(error)
      }
      if (signal?.aborted) return abort()
      job.abort = abort
      signal?.addEventListener('abort', abort, { once: true })
      this.pending.push(job)
      this.dispatch()
    })
  }
  dispatch() {
    if (this.closed) return
    for (const lane of this.lanes) {
      if (!this.pending.length) return
      if (lane.job) continue
      const job = (lane.job = this.pending.shift())
      if (!lane.worker) {
        const worker = (lane.worker = new Worker(new URL('./worker.js', import.meta.url), {
          resourceLimits: { maxOldGenerationSizeMb: 256 },
        }))
        worker.on('message', ({ error, status, result }) => {
          if (lane.worker !== worker) return
          this.finish(lane, error ? problem(status, error) : null, result)
        })
        const crash = () => {
          if (lane.worker === worker) this.finish(lane, problem(500, 'Не удалось выполнить расчёт.'))
        }
        worker.on('error', crash)
        worker.on('exit', crash)
      }
      job.timer = setTimeout(
        () =>
          this.finish(
            lane,
            problem(504, 'Расчёт занял слишком много времени. Уменьшите количество вариантов или циклов.'),
          ),
        this.timeout,
      )
      lane.worker.postMessage({ operation: job.operation, payload: job.payload })
    }
  }
  finish(lane, error, result) {
    const job = lane.job
    lane.job = null
    if (error) {
      const old = lane.worker
      lane.worker = null
      old?.terminate()
    }
    if (job) {
      clearTimeout(job.timer)
      job.signal?.removeEventListener('abort', job.abort)
      if (error) job.reject(error)
      else job.resolve(result)
    }
    this.dispatch()
  }
  close() {
    this.closed = true
    for (const job of this.pending.splice(0)) job.abort()
    for (const lane of this.lanes) this.finish(lane, problem(503, 'Сервер остановлен.'))
  }
}
