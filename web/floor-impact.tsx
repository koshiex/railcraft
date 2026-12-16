import { useEffect, useState } from 'react'
import {
  errorText,
  eventActor,
  eventLabel,
  lethalWarning,
  request,
  type Catalog,
  type Report,
} from './domain'
import type { RankedPair } from './floor'
import { Receipt } from './results'
import { Modal, Notice } from './ui'

type Side = RankedPair['left']

// The ranking returns only the first lethal hit per node. Request the full
// timeline only on inspection, and reject a replay from a different model.
function Hit({ job, c }: { job: Side; c: Catalog }) {
  const { profile, result, half } = job
  const hit = result.firstLethal!
  const [report, show] = useState<Report>()
  const [error, fail] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    request<Report>('simulate', { profile }, controller.signal)
      .then((r) => {
        if (controller.signal.aborted) return
        if (
          r.model !== result.model ||
          r.total !== result.total ||
          r.firstLethal?.charId !== hit.charId ||
          r.firstLethal.av !== hit.av
        ) {
          throw new Error('Расчёт изменился. Чтобы увидеть удар, сравните пары заново.')
        }
        show(r)
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(errorText(e))
      })
    return () => controller.abort()
  }, [job])
  // Several actions may occur at the same rounded AV. Match the recipient
  // and lethal flag, including periodic damage and transferred mark damage.
  const action = report?.timeline.find((e) => {
    if (e.av !== Math.round(hit.av * 100) / 100) return false
    const dot = e.burn ?? e.windShear ?? e.affliction
    return (
      e.incoming?.some(
        (h) =>
          (h.charId === hit.charId &&
            !h.owner &&
            ((h.damage?.lethal && !h.rescue) || (h.mark?.damage?.lethal && !h.mark.rescue))) ||
          h.mark?.transfers?.some((t) => t.charId === hit.charId && t.damage?.lethal && !t.rescue),
      ) || dot?.incoming?.some((h) => h.charId === hit.charId && !h.owner && h.damage.lethal && !h.rescue)
    )
  })
  return (
    <section className="floor-impact stack">
      <h3>Узел {half}</h3>
      <strong>{lethalWarning(c, hit, result.stoppedAt)}</strong>
      {error ? (
        <Notice alert>{error}</Notice>
      ) : !report ? (
        <p role="status">Открываем запись боя…</p>
      ) : action ? (
        <div>
          <p>
            {action.wave && <>Волна {action.wave} · </>}
            {eventActor(c, report, action)} · {eventLabel(action)}
          </p>
          <Receipt event={action} c={c} targets={report.byTarget} />
        </div>
      ) : (
        <p>Подробности этого удара недоступны. Откройте узел в бою и проверьте журнал.</p>
      )}
    </section>
  )
}

export function FloorImpact({ row, c, close }: { row: RankedPair; c: Catalog; close: () => void }) {
  return (
    <Modal title="Смертельный удар" close={close} wide>
      <div className="modal-content stack">
        {[row.left, row.right].map(
          (job) => job.result.firstLethal && <Hit job={job} key={job.index} c={c} />,
        )}
      </div>
    </Modal>
  )
}
