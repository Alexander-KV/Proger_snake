import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  boardDimensions,
  mapObjects,
  maxObjectCount,
  type MapObject,
} from '../arena/mapSettings'
import MapEditor from '../training/MapEditor'
import type { PreparedMap } from '../training/api'
import useMapEditor from '../training/useMapEditor'
import {
  defaultMatchBoard,
  maxFoodRefillTicks,
  organizerRoles,
  type MatchBoardConfig,
} from './settings'
import {
  MatchError,
  MatchSocket,
  requestId,
  type CreateMatchInput,
  type OrganizerRole,
} from './socket'

function validNumber(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max
}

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
  const [capacity, setCapacity] = useState(2)
  const [board, setBoard] = useState(defaultMatchBoard)
  const [disabledObjects, setDisabledObjects] = useState<
    Partial<Record<MapObject, boolean>>
  >({})
  const [role, setRole] = useState<OrganizerRole>('organizer_observer')
  const [customMap, setCustomMap] = useState(false)
  const editor = useMapEditor()
  const [error, setError] = useState<MatchError>()
  const [busy, setBusy] = useState(false)
  const key = useRef<{ payload: string; id: string }>(undefined)

  const config = { ...board }
  for (const object of mapObjects) {
    if (disabledObjects[object.key]) {
      config[object.key] = 0
      if ('refill' in object) config[object.refill] = 0
    }
  }
  const dimensionsValid = [board.width, board.height].every((value) =>
    validNumber(value, boardDimensions.min, boardDimensions.max),
  )
  const countsValid = mapObjects.every(
    ({ key }) =>
      disabledObjects[key] || validNumber(config[key], 1, maxObjectCount),
  )
  const refillValid = [
    config.normal_refill_ticks,
    config.gold_refill_ticks,
  ].every((value) => validNumber(value, 0, maxFoodRefillTicks))
  const total = mapObjects.reduce((sum, { key }) => sum + config[key], 0)
  const available = board.width * board.height - 3 * capacity
  const fits = total <= available
  const configValid = dimensionsValid && countsValid && refillValid
  const selectedMap = customMap ? editor.map : undefined
  const changed =
    !!selectedMap &&
    (capacity > selectedMap.arena.snakes.length ||
      (Object.keys(config) as (keyof MatchBoardConfig)[]).some((key) => {
        if (
          (key === 'normal_refill_ticks' && config.normal === 0) ||
          (key === 'gold_refill_ticks' && config.gold === 0)
        )
          return false
        return config[key] !== selectedMap.draft.config[key]
      }))
  const valid = configValid && (selectedMap ? !changed : fits)
  const preparingMap = customMap && editor.busy

  function loadSettings(saved: PreparedMap) {
    const next = { ...defaultMatchBoard }
    for (const key of Object.keys(next) as (keyof MatchBoardConfig)[]) {
      next[key] = saved.draft.config[key]
    }
    setBoard(next)
    setCapacity(saved.arena.snakes.length)
    setDisabledObjects(
      Object.fromEntries(mapObjects.map(({ key }) => [key, next[key] === 0])),
    )
    setError(undefined)
  }

  function numberInput(
    key: keyof MatchBoardConfig,
    min: number,
    max: number,
    disabled = false,
  ) {
    const value = board[key]
    return {
      type: 'number',
      min,
      max,
      step: 1,
      required: !disabled,
      disabled,
      value: disabled ? 0 : Number.isNaN(value) ? '' : value,
      'aria-invalid': !disabled && !validNumber(value, min, max),
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const next = event.target.valueAsNumber
        setBoard((previous) => ({ ...previous, [key]: next }))
      },
    }
  }

  function optionsChanged() {
    setError(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || preparingMap || !online || !valid) return
    setBusy(true)
    setError(undefined)
    try {
      const input: CreateMatchInput = {
        capacity,
        organizer_role: role,
        ...(selectedMap
          ? selectedMap.id === null
            ? { map_draft: selectedMap.draft }
            : { map_id: selectedMap.id }
          : { board: config }),
      }
      const payload = JSON.stringify(input)
      if (key.current?.payload !== payload)
        key.current = { payload, id: requestId() }
      const result = await socket.send('create_match', input, key.current.id)
      onCreated(result.id)
    } catch (failure) {
      if (failure instanceof MatchError) setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="match-form" onSubmit={submit}>
      <fieldset
        disabled={busy}
        className="match-settings"
        onChange={optionsChanged}
      >
        <legend className="sr-only">Настройки матча</legend>
        <fieldset
          className="match-settings-group"
          aria-describedby="match-dimension-limits"
        >
          <legend>Поле</legend>
          <div className="match-dimensions">
            <label>
              <span>Ширина</span>
              <input
                {...numberInput(
                  'width',
                  boardDimensions.min,
                  boardDimensions.max,
                )}
              />
            </label>
            <label>
              <span>Высота</span>
              <input
                {...numberInput(
                  'height',
                  boardDimensions.min,
                  boardDimensions.max,
                )}
              />
            </label>
          </div>
          <p id="match-dimension-limits" className="match-muted">
            От 8 до 32 клеток по каждой стороне.
          </p>
        </fieldset>
        <fieldset className="match-settings-group">
          <legend>Участники</legend>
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
          <fieldset className="match-roles">
            <legend>Роль организатора</legend>
            {(['organizer_observer', 'organizer_player'] as const).map(
              (value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="organizer-role"
                    checked={role === value}
                    onChange={() => setRole(value)}
                  />
                  {organizerRoles[value]}
                </label>
              ),
            )}
          </fieldset>
        </fieldset>
        <fieldset
          className="match-settings-group match-object-settings"
          aria-describedby="match-refill-help"
        >
          <legend>Игровые объекты</legend>
          <table className="match-objects">
            <thead>
              <tr>
                <th scope="col">Объект</th>
                <th scope="col">Количество на старте</th>
                <th scope="col">Интервал, тактов</th>
              </tr>
            </thead>
            <tbody>
              {mapObjects.map((object) => {
                const disabled = !!disabledObjects[object.key]
                return (
                  <tr key={object.key}>
                    <th scope="row">
                      <label className="match-object-toggle">
                        <input
                          type="checkbox"
                          checked={!disabled}
                          onChange={(event) => {
                            const disabled = !event.target.checked
                            setDisabledObjects((previous) => ({
                              ...previous,
                              [object.key]: disabled,
                            }))
                          }}
                        />
                        <span
                          className={`match-object-marker arena-${object.marker}`}
                          aria-hidden="true"
                        />
                        {object.label}
                      </label>
                    </th>
                    <td>
                      <input
                        {...numberInput(
                          object.key,
                          1,
                          maxObjectCount,
                          disabled,
                        )}
                        aria-label={`Количество — ${object.label}`}
                      />
                    </td>
                    <td>
                      {'refill' in object ? (
                        <input
                          {...numberInput(
                            object.refill,
                            0,
                            maxFoodRefillTicks,
                            disabled,
                          )}
                          aria-label={`Интервал пополнения — ${object.label}`}
                          aria-describedby="match-refill-help"
                        />
                      ) : (
                        <span className="match-muted">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p id="match-refill-help" className="match-muted">
            Еда пополняется до заданного количества каждые N тактов. Интервал 0
            отключает пополнение.
          </p>
          <div className="match-object-budget" role="status">
            {!countsValid ? (
              <p className="match-error">
                Укажите целое количество для всех включённых объектов.
              </p>
            ) : !refillValid ? (
              <p className="match-error">
                Интервал должен быть целым числом от 0 до 300.
              </p>
            ) : (
              dimensionsValid &&
              (!selectedMap || changed) && (
                <p className={fits ? 'match-muted' : 'match-error'}>
                  {fits
                    ? `Занято ${total} из ${available} клеток для объектов.`
                    : `Выбрано ${total} объектов. Поместится ${available}. Уменьшите количество или увеличьте поле.`}
                </p>
              )
            )}
          </div>
        </fieldset>
        <fieldset className="match-settings-group match-object-settings">
          <legend>Карта</legend>
          <div className="match-actions">
            <button
              type="button"
              className="match-button"
              aria-expanded={customMap}
              onClick={() => {
                optionsChanged()
                setCustomMap((open) => !open)
              }}
            >
              {customMap
                ? 'Использовать случайную карту'
                : 'Редактировать или загрузить карту'}
            </button>
          </div>
          {customMap && (
            <MapEditor
              editor={editor}
              config={{ ...config, snake_count: capacity, tick_limit: 300 }}
              configValid={configValid}
              changed={changed}
              disabled={busy}
              onLoad={loadSettings}
            />
          )}
        </fieldset>
      </fieldset>
      {error && (
        <p role="alert" className="match-error">
          {error.message}
        </p>
      )}
      <div className="match-actions">
        {error?.matchId === undefined ? (
          <button
            className="match-button is-primary"
            disabled={busy || preparingMap || !online || !valid}
          >
            {busy ? 'Создаём…' : 'Создать'}
          </button>
        ) : (
          <button
            type="button"
            className="match-button is-primary"
            onClick={() => onCreated(error.matchId!)}
          >
            Открыть текущий матч
          </button>
        )}
        <button
          type="button"
          className="match-button"
          onClick={onCancel}
          disabled={busy}
        >
          Отмена
        </button>
      </div>
    </form>
  )
}
