import { maxSnakes, snakeLimit, standardBoardSizes } from '../training/api'
import MatchCreationSummary from './MatchCreationSummary'
import { MATCH_NAME_LIMIT } from './title'
import RoundPlanner, { AppleFields } from './RoundPlanner'
import {
  appleCount,
  mapProblem,
  roundPayload,
  roundProblem,
  type Round,
} from './roundPlan'
import {
  defaultRules,
  intervals,
  scoringLabels,
  scoringTitle,
  type Scoring,
} from './rules'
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
  const [returnToReview, setReturnToReview] = useState(false)
  const [intervalMs, setIntervalMs] = useState(defaultRules.interval_ms)
  const [name, setName] = useState('')
  const [capacity, setCapacity] = useState(2)
  const [allowedControllers, setAllowedControllers] = useState<
    ControllerType[]
  >(availableControllerTypes)
  const [count, setCount] = useState<number | ''>(1)
  const [scoring, setScoring] = useState<Scoring>('points')
  const [weight, setWeight] = useState(70)
  const [editingRound, setEditingRound] = useState<number | null>(null)
  const [defaults, setDefaults] = useState<Partial<Round>>({})
  const [changes, setChanges] = useState<Record<number, Partial<Round>>>({})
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

  const baseMap = custom ?? boardSize
  const common: Round = {
    map: baseMap,
    ticks: tickLimit,
    interval: intervalMs,
    preparation: 10,
    pause: 5,
    normal: appleCount(baseMap, 'normal'),
    gold: appleCount(baseMap, 'gold'),
    randomize: true,
    replenish: true,
    ...defaults,
  }
  const rounds = Array.from(
    { length: Math.max(1, Math.min(20, Math.floor(Number(count)))) },
    (_, index) => {
      const map = changes[index]?.map ?? baseMap
      return {
        ...common,
        map,
        normal: defaults.normal ?? appleCount(map, 'normal'),
        gold: defaults.gold ?? appleCount(map, 'gold'),
        ...changes[index],
      }
    },
  )
  const commonProblem = mapProblem(common, capacity)
  const problems = rounds.map((round, i) => roundProblem(round, capacity, i))
  const invalid = problems.findIndex(Boolean)
  const problem =
    invalid < 0 ? '' : 'Раунд ' + (invalid + 1) + '. ' + problems[invalid]
  const championship = rounds.length > 1 && scoring !== 'separate'
  const scoringText = championship
    ? scoringTitle(scoring, weight)
    : 'Итоги по раундам'

  function updateCommon(values: Partial<Round>) {
    setDefaults({ ...defaults, ...values })
    optionsChanged()
  }
  function update(indices: number[], values: Partial<Round> | null) {
    const next = { ...changes }
    for (const index of indices) {
      if (values === null) delete next[index]
      else next[index] = { ...next[index], ...values }
    }
    setChanges(next)
    optionsChanged()
  }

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
      editingRound !== null ||
      (step >= 2 && problem) ||
      !allowedControllers.length ||
      (step === 1 && (mapPanel || !compatible))
    )
      return
    if (step === 2 && count !== rounds.length) return
    if (step < steps.length - 1) {
      if (returnToReview && compatible && !problem) {
        setReturnToReview(false)
        navigate(steps.length - 1)
      } else {
        navigate(step + 1)
      }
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
          rules: {
            ...defaultRules,
            interval_ms: intervalMs,
            championship,
            scoring: championship ? scoring : 'points',
            win_weight: weight,
          },
          ...(custom ? { map_draft: custom.draft } : { board_size: boardSize }),
          round_schedule: rounds.map((round, i) =>
            roundPayload(round, i, common),
          ),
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
      className={`match-form${(step === 1 && editing) || step >= 2 ? ' match-form-wide' : ''}`}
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
                  if (snakeLimit(boardSize, boardSize) < count) {
                    const size = standardBoardSizes.find(
                      (candidate) => snakeLimit(candidate, candidate) >= count,
                    )
                    if (size !== undefined) setBoardSize(size)
                  }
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
            <label>
              <span>Длительность такта</span>
              <select
                value={intervalMs}
                onChange={(event) => setIntervalMs(Number(event.target.value))}
              >
                {intervals.map((ms) => (
                  <option key={ms} value={ms}>
                    {ms} мс
                  </option>
                ))}
              </select>
            </label>
            <NumberField
              label="Лимит тактов"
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
            {!mapPanel && (
              <fieldset className="plan-food">
                <legend>Яблоки</legend>
                <AppleFields round={common} change={updateCommon} />
                {commonProblem && compatible && (
                  <p className="match-error" role="alert">
                    {commonProblem}
                  </p>
                )}
                <p className="match-muted">
                  По умолчанию количество берётся с каждой карты. Введённые
                  значения применяются ко всем раундам. На превью показан пример
                  размещения.
                </p>
                <button
                  type="button"
                  className="match-link"
                  onClick={() => {
                    const next = { ...defaults }
                    delete next.normal
                    delete next.gold
                    setDefaults(next)
                    optionsChanged()
                  }}
                >
                  Вернуть количество с карт
                </button>
              </fieldset>
            )}
          </div>
        ) : step === 2 ? (
          <>
            <RoundPlanner
              rounds={rounds}
              common={common}
              capacity={capacity}
              count={count}
              setCount={(value) => {
                setCount(value)
                optionsChanged()
              }}
              update={update}
              updateCommon={updateCommon}
              editing={editingRound}
              setEditing={setEditingRound}
            />
            {editingRound === null && rounds.length > 1 && (
              <div
                className="plan-scoring match-settings"
                onChange={optionsChanged}
              >
                <label>
                  <span>Система зачёта</span>
                  <select
                    value={scoring}
                    onChange={(e) => setScoring(e.target.value as Scoring)}
                  >
                    {Object.entries(scoringLabels).map(([key, title]) => (
                      <option key={key} value={key}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                {scoring === 'combined' && (
                  <label>
                    <span>{scoringText}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={weight}
                      onChange={(e) => setWeight(Number(e.target.value))}
                    />
                  </label>
                )}
                <p className="match-muted">
                  {
                    {
                      points:
                        '3 балла за победу, 1 за другое участие, 0 за пропуск. При равенстве сравниваются игровые очки.',
                      wins: 'Побеждает команда с наибольшим числом побед. При равенстве решают игровые очки.',
                      score:
                        'Учитывается сумма очков за яблоки. При равенстве решает число побед.',
                      combined:
                        'Складываются взвешенные доли побед и очков от лучшей суммы. При равенстве решают победы, затем очки.',
                      separate:
                        'Победители определяются в каждом раунде отдельно.',
                    }[scoring]
                  }
                </p>
              </div>
            )}
            {problem && (
              <p role="alert" className="match-error">
                {problem}
              </p>
            )}
          </>
        ) : (
          <MatchCreationSummary
            name={name.trim()}
            capacity={capacity}
            tickLimit={tickLimit}
            intervalMs={intervalMs}
            allowedControllers={allowedControllers}
            map={custom}
            boardSize={boardSize}
            rounds={rounds}
            scoringText={scoringText}
            busy={busy}
            onEdit={(target) => {
              setReturnToReview(true)
              navigate(target)
            }}
          />
        )}
      </section>
      {editingRound === null && !(step === 1 && mapPanel) && (
        <div className="match-actions">
          <button
            type="button"
            className="match-button"
            onClick={() => {
              setReturnToReview(false)
              if (step) navigate(step - 1)
              else onCancel()
            }}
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
              (step >= 2 && !!problem) ||
              (step === steps.length - 1 && !online)
            }
          >
            {step < steps.length - 1
              ? returnToReview && compatible && !problem
                ? 'К проверке настроек'
                : 'Далее'
              : busy
                ? 'Создаём…'
                : 'Создать матч'}
          </button>
        </div>
      )}
    </form>
  )
}
