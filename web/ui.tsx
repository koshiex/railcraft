import { useLayoutEffect, useRef, useState, useId, type ReactNode } from 'react'
import { X, Flame, Wind, Atom, Zap, Snowflake, Sun, Orbit, Info } from 'lucide-react'
import { type ElementKey, elements } from './domain'
export function Avatar({ id, size = 40 }: { id: string; size?: number }) {
  return (
    <img
      className="avatar"
      src={'/avatars/' + id + '.png'}
      height={size}
      width={size}
      alt=""
      loading="lazy"
    />
  )
}
export function Element({ id, size = 15 }: { id: ElementKey; size?: number }) {
  const Icon = {
    Physical: Orbit,
    Wind,
    Quantum: Atom,
    Ice: Snowflake,
    Fire: Flame,
    Thunder: Zap,
    Imaginary: Sun,
  }[id]
  return (
    <span role="img" className={'element ' + id} title={elements[id]} aria-label={elements[id]}>
      <Icon size={size} />
    </span>
  )
}
export function guardFields(e: React.MouseEvent<HTMLElement>) {
  if (!(e.target instanceof window.Element) || !e.target.closest('.primary, .segments button')) return
  const invalid = e.currentTarget.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
  if (!invalid) return
  e.preventDefault()
  e.stopPropagation()
  const details = invalid.closest('details')
  if (details) details.open = true
  invalid.focus()
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close while the native dialog is still attached so focus returns to its trigger.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = previous
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onClickCapture={guardFields}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={(e) => {
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Закрыть">
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Notice({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <div className={'notice' + (alert ? ' error' : '')} role={alert ? 'alert' : 'note'}>
      <Info size={16} />
      <div>{children}</div>
    </div>
  )
}
export function Numeric({
  label,
  value,
  min,
  max,
  onChange,
  unit,
  step = 1,
  hint,
}: {
  label: string
  value?: number
  min: number
  max: number
  onChange: (n: number | undefined) => void
  unit?: string
  step?: number
  hint?: string
}) {
  const [draft, setDraft] = useState<string>()
  const shown = value === undefined ? '' : String(Math.round(value * 100000) / 100000)
  const id = useId()
  const valid = (s: string) =>
    s === ''
      ? hint !== undefined
      : Number.isFinite(+s) && +s >= min && +s <= max && (step !== 1 || Number.isInteger(+s))
  const invalid = draft !== undefined && !valid(draft)
  return (
    <label className="field">
      {label}
      <span className="number">
        <input
          type="number"
          aria-label={label}
          aria-invalid={invalid}
          aria-describedby={invalid ? id : undefined}
          inputMode="decimal"
          min={min}
          max={max}
          step={step === 1 ? 1 : 'any'}
          value={draft ?? shown}
          placeholder={hint}
          onChange={(e) => {
            const s = e.target.value
            setDraft(s)
            if (valid(s)) onChange(s === '' ? undefined : +s)
          }}
          onBlur={() => {
            if (!invalid) setDraft(undefined)
          }}
        />
        {unit && <span>{unit}</span>}
      </span>
      {invalid && (
        <span id={id} role="alert" className="bad">
          {step === 1 ? 'Целое число' : 'Число'} от {min} до {max}
        </span>
      )}
    </label>
  )
}
export function Check({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}
export function Segments<T extends string>({
  value,
  choices,
  onChange,
}: {
  value: T
  choices: Partial<Record<T, string>>
  onChange: (k: T) => void
}) {
  return (
    <div className="segments">
      {(Object.keys(choices) as T[]).map((k) => (
        <button key={k} aria-pressed={value === k} onClick={() => onChange(k)}>
          {choices[k]}
        </button>
      ))}
    </div>
  )
}
