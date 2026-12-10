import NumberField from '../components/NumberField'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { MapLibrary } from '../maps/MapLibrary'
import MapEditor, { SelectedMap } from '../maps/MapEditor'
import type { PreparedMap } from '../training/api'
import { MatchError, MatchSocket, requestId } from './socket'

const steps = [
  'Настройки матча',
  'Настройка карты',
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
  const [tickLimit, setTickLimit] = useState<number | ''>(300)
  const [boardSize, setBoardSize] = useState(24)
  const [custom, setCustom] = useState<PreparedMap>()
  const [mapPanel, setMapPanel] = useState<'library' | 'new' | 'edit'>()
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

  const editing = mapPanel === 'new' || mapPanel === 'edit'
  const compatible = !custom || custom.arena.snakes.length >= capacity

  function selectMap(value: PreparedMap | undefined) {
    setCustom(value)
    setMapPanel(undefined)
    optionsChanged()
  }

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
    if (busy || (step === 1 && (mapPanel || !compatible))) return
    if (step < steps.length - 1) {
      navigate(step + 1)
      return
    }
    if (!online || tickLimit === '') return
    setBusy(true)
    setError(undefined)
    try {
      key.current ??= requestId()
      const result = await socket.send(
        'create_match',
        {
          capacity,
          ...(custom ? { map_draft: custom.draft } : { board_size: boardSize }),
          preparation_minutes: Number(minutes),
          tick_limit: tickLimit,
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
    <form
      className={`match-form${step === 1 && editing ? ' match-form-wide' : ''}`}
      onSubmit={submit}
    >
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
        {step === 0 ? (
          <fieldset
            disabled={busy}
            className="match-settings"
            onChange={optionsChanged}
          >
            <label>
              <span>Количество команд</span>
              <select
                value={capacity}
                onChange={(event) => setCapacity(Number(event.target.value))}
              >
                {[2, 3, 4].map((count) => (
                  <option key={count}>{count}</option>
                ))}
              </select>
            </label>
            <NumberField
              label="Время на написание алгоритмов, мин."
              min={1}
              max={120}
              required
              value={minutes === '' ? '' : Number(minutes)}
              onValueChange={(value) => {
                setMinutes(String(value))
                optionsChanged()
              }}
            />
            <NumberField
              label="Лимит тиков"
              min={1}
              max={1000}
              required
              value={tickLimit}
              onValueChange={(value) => {
                setTickLimit(value)
                optionsChanged()
              }}
            />
          </fieldset>
        ) : step === 1 ? (
          <div className="match-map-step">
            {!editing && (
              <div
                className="map-toolbar"
                role="group"
                aria-label="Источник карты"
              >
                <button
                  type="button"
                  className="match-button"
                  aria-pressed={!custom && !mapPanel}
                  onClick={() => selectMap(undefined)}
                >
                  Стандартная карта
                </button>
                <button
                  type="button"
                  className="match-button"
                  aria-pressed={mapPanel === 'library'}
                  onClick={() => setMapPanel('library')}
                >
                  Мои карты
                </button>
                <button
                  type="button"
                  className="match-button"
                  onClick={() => setMapPanel('new')}
                >
                  Создать карту
                </button>
              </div>
            )}
            {mapPanel === 'library' ? (
              <>
                <MapLibrary capacity={capacity} onSelect={selectMap} />
                <button
                  type="button"
                  className="match-button"
                  onClick={() => setMapPanel(undefined)}
                >
                  К настройке карты
                </button>
              </>
            ) : editing ? (
              <MapEditor
                mode="match"
                initial={mapPanel === 'edit' ? custom : undefined}
                capacity={capacity}
                onApply={selectMap}
                onCancel={() => setMapPanel(undefined)}
              />
            ) : custom ? (
              <>
                <SelectedMap map={custom} />
                {compatible && (
                  <button
                    type="button"
                    className="match-button"
                    onClick={() => setMapPanel('edit')}
                  >
                    Редактировать карту
                  </button>
                )}
                {!compatible && (
                  <p className="match-error" role="alert">
                    На карте не хватает стартовых позиций для выбранного числа
                    команд.
                  </p>
                )}
              </>
            ) : (
              <div className="match-settings" onChange={optionsChanged}>
                <label>
                  <span>Размер карты</span>
                  <select
                    value={boardSize}
                    onChange={(event) =>
                      setBoardSize(Number(event.target.value))
                    }
                  >
                    {[16, 24, 32].map((size) => (
                      <option key={size} value={size}>
                        {size} × {size}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>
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
              <dt>Лимит тиков</dt>
              <dd>{tickLimit}</dd>
            </div>
            <div>
              <dt>Размер карты</dt>
              <dd>
                {custom
                  ? `${custom.name} · ${custom.arena.width} × ${custom.arena.height}`
                  : `${boardSize} × ${boardSize}`}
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
      {!(step === 1 && mapPanel) && (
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
            disabled={
              busy || (step === 1 && !compatible) || (step === 2 && !online)
            }
          >
            {step < 2 ? 'Далее' : busy ? 'Создаём…' : 'Создать матч'}
          </button>
        </div>
      )}
    </form>
  )
}
