import { screen } from './screen.ts'
self.onmessage = ({ data }) => {
  const result = screen(data.pool, data.bases, data.limits, undefined, (checked) =>
    self.postMessage({ checked }),
  )
  self.postMessage({ result })
}
