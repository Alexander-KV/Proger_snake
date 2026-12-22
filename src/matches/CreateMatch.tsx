import { maxSnakes, snakeLimit, standardBoardSizes } from '../training/api'
import { MATCH_NAME_LIMIT } from './title'
import RuleFields from './RuleFields'
import { defaultRules } from './rules'
import NumberField from '../components/NumberField'
import { useToast } from '../components/useToast'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { MapLibrary } from '../maps/MapLibrary'
import MapEditor, { SelectedMap } from '../maps/MapEditor'
import type { PreparedMap } from '../training/api'
import { MatchError, MatchSocket, requestId } from './socket'
import {
  controllerLabels,
  availableControllerTypes,
  type ControllerType,
} from './controllerTypes'

const steps = [
  'Настройки матча',
  'Настройка карты',
  'Раунды',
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
  const [rules, setRules] = useState(defaultRules)
  const [name, setName] = useState('')
  const [capacity, setCapacity] = useState(2)
  const [allowedControllers, setAllowedControllers] = useState<
    ControllerType[]
  >(availableControllerTypes)
  const [rounds, setRounds] = useState([
    {
      id: 1,
      preparation: 10 as number | '',
      pause: null as number | '' | null,
    },
  ])
  const nextRoundId = useRef(2)
  const roundPlan = useRef<HTMLDivElement>(null)
  const showAddedRound = useRef(false)
  const [tickLimit, setTickLimit] = useState<number | ''>(300)
  const [boardSize, setBoardSize] = useState(24)
  const [custom, setCustom] = useState<PreparedMap>()
  const [mapPanel, setMapPanel] = useState<'library' | 'new' | 'edit'>()
  const notify = useToast()
  const [busy, setBusy] = useState(false)
  const key = useRef<string | undefined>(undefined)
  const activeStep = useRef<HTMLLIElement>(null)
  const focusStep = useRef(false)

  useLayoutEffect(() => {
    if (focusStep.current) {
      focusStep.current = false
      activeStep.current?.focus()
    }
  }, [step])

  useLayoutEffect(() => {
    if (showAddedRound.current && roundPlan.current) {
      showAddedRound.current = false
      roundPlan.current.scrollLeft = roundPlan.current.scrollWidth
    }
  }, [rounds.length])

  const editing = mapPanel === 'new' || mapPanel === 'edit'
  const compatible =
    !custom ||
    Math.min(
      custom.arena.snakes.length,
      snakeLimit(custom.arena.width, custom.arena.height),
    ) >= capacity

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
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (
      busy ||
      !allowedControllers.length ||
      (step === 1 && (mapPanel || !compatible))
    )
      return
    if (step < steps.length - 1) {
      navigate(step + 1)
      return
    }
    if (!online || tickLimit === '') return
    setBusy(true)
    try {
      key.current ??= requestId()
      const result = await socket.send(
        'create_match',
        {
          name: name.trim() || null,
          capacity,
          allowed_controller_types: allowedControllers,
          rules,
          ...(custom ? { map_draft: custom.draft } : { board_size: boardSize }),
          round_schedule: rounds.map(({ preparation, pause }) => ({
            preparation_minutes: preparation,
            break_before_minutes: pause,
          })),
          tick_limit: tickLimit,
        },
        key.current,
      )
      notify('Матч создан.', 'success')
      onCreated(result.id)
    } catch (failure) {
      notify(
        failure instanceof MatchError
          ? failure.message
          : 'Не удалось создать матч. Попробуйте ещё раз.',
        'error',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className={`match-form${(step === 1 && editing) || step === 2 ? ' match-form-wide' : ''}`}
      onSubmit={submit}
    >
      <ol className="match-create-steps" aria-label="Этапы создания матча">
        {steps.map((title, index) => (
          <li
            key={title}
            id={index === step ? 'match-create-step' : undefined}
            ref={index === step ? activeStep : undefined}
            aria-current={index === step ? 'step' : undefined}
            tabIndex={index === step ? -1 : undefined}
          >
            {title}
          </li>
        ))}
      </ol>
      <section aria-labelledby="match-create-step">
        {step === 0 ? (
          <fieldset
            disabled={busy}
            className="match-settings"
            onChange={optionsChanged}
          >
            <label>
              <span>
                Название матча{' '}
                <span className="match-optional">(необязательно)</span>
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={MATCH_NAME_LIMIT}
                placeholder="Чемпионат 2026"
              />
            </label>
            <label>
              <span>Количество команд</span>
              <select
                value={capacity}
                onChange={(event) => {
                  const count = Number(event.target.value)
                  setCapacity(count)
                  if (snakeLimit(boardSize, boardSize) < count) setBoardSize(24)
                }}
              >
                {Array.from(
                  { length: maxSnakes - 1 },
                  (_, index) => index + 2,
                ).map((count) => (
                  <option key={count}>{count}</option>
                ))}
              </select>
            </label>
            <RuleFields
              rules={rules}
              onChange={(next) => {
                setRules(next)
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
            <fieldset className="match-controller-options">
              <legend>Способы создания алгоритма</legend>
              <div className="match-actions">
                {availableControllerTypes.map((kind) => (
                  <label key={kind}>
                    <input
                      type="checkbox"
                      checked={allowedControllers.includes(kind)}
                      onChange={(event) => {
                        setAllowedControllers(
                          event.target.checked
                            ? [...allowedControllers, kind]
                            : allowedControllers.filter(
                                (value) => value !== kind,
                              ),
                        )
                        optionsChanged()
                      }}
                    />
                    <span
                      className="match-controller-check"
                      aria-hidden="true"
                    />
                    <span className="match-controller-label">
                      {controllerLabels[kind]}
                    </span>
                  </label>
                ))}
              </div>
              {!allowedControllers.length && (
                <p className="match-error" role="alert">
                  Выберите хотя бы один способ создания алгоритма.
                </p>
              )}
            </fieldset>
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
                    {standardBoardSizes
                      .filter((size) => snakeLimit(size, size) >= capacity)
                      .map((size) => (
                        <option key={size} value={size}>
                          {size} × {size}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            )}
          </div>
        ) : step === 2 ? (
          <>
            <div className="match-round-plan" ref={roundPlan}>
              {rounds.map((round, index) => (
                <div className="match-round-plan-entry" key={round.id}>
                  {round.pause !== null && (
                    <fieldset className="match-round-card">
                      <legend>Перерыв</legend>
                      <NumberField
                        label="Отдых, мин."
                        min={0}
                        max={120}
                        required
                        value={round.pause}
                        onValueChange={(pause) => {
                          setRounds(
                            rounds.map((entry) =>
                              entry.id === round.id
                                ? { ...entry, pause }
                                : entry,
                            ),
                          )
                          optionsChanged()
                        }}
                      />
                    </fieldset>
                  )}
                  <fieldset className="match-round-card">
                    <legend>Раунд {index + 1}</legend>
                    <NumberField
                      label={
                        index === 0
                          ? 'Написание алгоритмов, мин.'
                          : 'Доработка алгоритмов, мин.'
                      }
                      min={1}
                      max={120}
                      required
                      value={round.preparation}
                      onValueChange={(preparation) => {
                        setRounds(
                          rounds.map((entry) =>
                            entry.id === round.id
                              ? { ...entry, preparation }
                              : entry,
                          ),
                        )
                        optionsChanged()
                      }}
                    />
                    {rounds.length > 1 && (
                      <button
                        type="button"
                        className="match-button"
                        onClick={() => {
                          setRounds(
                            rounds
                              .filter((entry) => entry.id !== round.id)
                              .map((entry, position) =>
                                position === 0
                                  ? { ...entry, pause: null }
                                  : entry,
                              ),
                          )
                          optionsChanged()
                        }}
                      >
                        Удалить раунд
                      </button>
                    )}
                  </fieldset>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="match-button"
              disabled={rounds.length >= 20}
              onClick={() => {
                showAddedRound.current = true
                setRounds([
                  ...rounds,
                  { id: nextRoundId.current++, preparation: 10, pause: 5 },
                ])
                optionsChanged()
              }}
            >
              Добавить раунд
            </button>
          </>
        ) : (
          <dl className="match-setting-summary">
            {name.trim() && (
              <div>
                <dt>Название матча</dt>
                <dd>{name.trim()}</dd>
              </div>
            )}
            <div>
              <dt>Количество команд</dt>
              <dd>{capacity}</dd>
            </div>
            <div>
              <dt>Доступные способы управления</dt>
              <dd>
                {allowedControllers
                  .map((kind) => controllerLabels[kind])
                  .join(', ')}
              </dd>
            </div>
            <div>
              <dt>Количество раундов</dt>
              <dd>{rounds.length}</dd>
            </div>
            <div>
              <dt>Лимит тиков</dt>
              <dd>{tickLimit}</dd>
            </div>
            {rounds.map((round, index) => (
              <div key={round.id}>
                <dt>Раунд {index + 1}</dt>
                <dd>
                  {round.pause !== null && `Перерыв — ${round.pause} мин. · `}
                  Подготовка — {round.preparation} мин.
                </dd>
              </div>
            ))}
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
              busy ||
              !allowedControllers.length ||
              (step === 1 && !compatible) ||
              (step === steps.length - 1 && !online)
            }
          >
            {step < steps.length - 1
              ? 'Далее'
              : busy
                ? 'Создаём…'
                : 'Создать матч'}
          </button>
        </div>
      )}
    </form>
  )
}
