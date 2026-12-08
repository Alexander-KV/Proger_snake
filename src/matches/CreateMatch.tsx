import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { MatchError, MatchSocket, requestId } from './socket'

const steps = [
  'Настройки матча',
  'Настройка поля',
  'Проверка настроек',
] as const

export default function CreateMatch({
  socket,
  online,
  onCreated,
  onCancel,
}: {
  socket: MatchSocket
  online: boolean
  onCreated: (id: number) => void
  onCancel: () => void
}) {
  const [step, setStep] = useState(0)
  const [capacity, setCapacity] = useState(2)
  const [minutes, setMinutes] = useState('10')
  const [boardSize, setBoardSize] = useState(24)
  const [error, setError] = useState<MatchError>()
  const [busy, setBusy] = useState(false)
  const key = useRef<string | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusStep = useRef(false)

  useLayoutEffect(() => {
    if (focusStep.current) {
      focusStep.current = false
      heading.current?.focus()
    }
  }, [step])

  function navigate(next: number) {
    focusStep.current = true
    setStep(next)
  }

  function optionsChanged() {
    key.current = undefined
    setError(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (step < steps.length - 1) {
      navigate(step + 1)
      return
    }
    if (!online) return
    setBusy(true)
    setError(undefined)
    try {
      key.current ??= requestId()
      const result = await socket.send(
        'create_match',
        {
          capacity,
          board_size: boardSize,
          preparation_minutes: Number(minutes),
        },
        key.current,
      )
      onCreated(result.id)
    } catch (failure) {
      if (failure instanceof MatchError) setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="match-form" onSubmit={submit}>
      <ol className="match-create-steps" aria-label="Этапы создания матча">
        {steps.map((title, index) => (
          <li key={title} aria-current={index === step ? 'step' : undefined}>
            {title}
          </li>
        ))}
      </ol>
      <section
        className="match-setup-panel"
        aria-labelledby="match-create-step"
      >
        <h2 id="match-create-step" ref={heading} tabIndex={-1}>
          {steps[step]}
        </h2>
        {step < 2 ? (
          <fieldset
            disabled={busy}
            className="match-settings"
            onChange={optionsChanged}
          >
            {step === 0 ? (
              <>
                <label>
                  <span>Количество команд</span>
                  <select
                    value={capacity}
                    onChange={(event) =>
                      setCapacity(Number(event.target.value))
                    }
                  >
                    {[2, 3, 4].map((count) => (
                      <option key={count}>{count}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Время на написание алгоритмов, мин.</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    step={1}
                    required
                    value={minutes}
                    onChange={(event) => setMinutes(event.target.value)}
                  />
                </label>
              </>
            ) : (
              <label>
                <span>Размер поля</span>
                <select
                  value={boardSize}
                  onChange={(event) => setBoardSize(Number(event.target.value))}
                >
                  {[16, 24, 32].map((size) => (
                    <option key={size} value={size}>
                      {size} × {size}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
        ) : (
          <dl className="match-setting-summary">
            <div>
              <dt>Количество команд</dt>
              <dd>{capacity}</dd>
            </div>
            <div>
              <dt>Время на написание алгоритмов</dt>
              <dd>{minutes} мин.</dd>
            </div>
            <div>
              <dt>Размер поля</dt>
              <dd>
                {boardSize} × {boardSize}
              </dd>
            </div>
          </dl>
        )}
      </section>
      {error && (
        <p role="alert" className="match-error">
          {error.message}
        </p>
      )}
      <div className="match-actions">
        <button
          type="button"
          className="match-button"
          onClick={step ? () => navigate(step - 1) : onCancel}
          disabled={busy}
        >
          {step ? 'Назад' : 'Отмена'}
        </button>
        <button
          type="submit"
          className="match-button is-primary"
          disabled={busy || (step === 2 && !online)}
        >
          {step < 2 ? 'Далее' : busy ? 'Создаём…' : 'Создать матч'}
        </button>
      </div>
    </form>
  )
}
