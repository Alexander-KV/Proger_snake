import { useState, type CSSProperties } from 'react'
import { useToast } from '../components/useToast'
import NumberField from '../components/NumberField'
import { MapCard, MapLibrary } from '../maps/MapLibrary'
import MapEditor from '../maps/MapEditor'
import {
  snakeLimit,
  standardBoardSizes,
  type PreparedMap,
} from '../training/api'
import type { MatchLobbyData } from './socket'

function roundSettings(
  map: PreparedMap | null,
  size: number,
  ticks?: number | '',
  minutes?: number | '',
) {
  return {
    map_draft: map?.draft ?? null,
    map_name: map?.name || undefined,
    board_size: map ? undefined : size,
    tick_limit: ticks,
    preparation_minutes: minutes,
  }
}

export default function NextRoundSettings({
  data,
  disabled,
  onSave,
}: {
  data: MatchLobbyData
  disabled: boolean
  onSave: (settings: object) => Promise<boolean>
}) {
  const [panel, setPanel] = useState<
    'standard' | 'selected' | 'preview' | 'library' | 'create' | 'edit'
  >(data.editable_map ? 'selected' : 'standard')
  const [map, setMap] = useState<PreparedMap | null>(data.editable_map)
  const [editSource, setEditSource] = useState<PreparedMap>()
  const boardSizes = standardBoardSizes.filter(
    (value) => snakeLimit(value, value) >= data.capacity,
  )
  const [size, setSize] = useState(
    boardSizes.includes(data.board_size)
      ? data.board_size
      : boardSizes.includes(24)
        ? 24
        : boardSizes[0],
  )
  const [ticks, setTicks] = useState<number | ''>(data.tick_limit)
  const [minutes, setMinutes] = useState<number | ''>(data.preparation_minutes)
  const [savedSettings, setSavedSettings] = useState<string>()
  const notify = useToast()

  const mapOnly = data.status !== 'break'
  const canSave = panel === 'standard' || panel === 'preview'
  const displayedMap = panel === 'selected' ? data.editable_map : map
  const settings = roundSettings(
    map,
    size,
    mapOnly ? undefined : ticks,
    mapOnly ? undefined : minutes,
  )
  const settingsKey = JSON.stringify(settings)
  const initialSettingsKey = JSON.stringify(
    roundSettings(
      data.editable_map,
      data.board_size,
      mapOnly ? undefined : data.tick_limit,
      mapOnly ? undefined : data.preparation_minutes,
    ),
  )
  const dirty = settingsKey !== (savedSettings ?? initialSettingsKey)

  function selectMap(value: PreparedMap | undefined) {
    setMap(value ?? null)
    setPanel(value ? 'preview' : 'standard')
  }

  return (
    <form
      className="match-round-map-layout"
      onSubmit={async (event) => {
        event.preventDefault()
        if (
          !canSave ||
          !dirty ||
          disabled ||
          (!mapOnly && (ticks === '' || minutes === ''))
        )
          return
        if (await onSave(settings)) {
          setSavedSettings(settingsKey)
          setPanel('selected')
          notify(
            mapOnly ? 'Карта сохранена.' : 'Настройки раунда сохранены.',
            'success',
          )
        }
      }}
    >
      <h2 className="match-round-map-title">
        {mapOnly ? 'Карта' : 'Настройки'} раунда{' '}
        {data.round_number + (mapOnly ? 0 : 1)}
      </h2>
      {!mapOnly && (
        <fieldset
          className="match-settings match-round-parameters"
          disabled={disabled || panel === 'selected'}
        >
          <NumberField
            label="Лимит тактов"
            min={1}
            max={1000}
            required
            value={ticks}
            onValueChange={setTicks}
          />
          <NumberField
            label="Доработка алгоритмов, мин."
            min={1}
            max={120}
            required
            value={minutes}
            onValueChange={setMinutes}
          />
        </fieldset>
      )}
      <section className="match-round-map-section" aria-label="Настройка карты">
        <fieldset
          className="match-round-map-choices"
          disabled={disabled}
          aria-label="Выбор карты"
        >
          <button
            type="button"
            className="match-button"
            aria-pressed={panel === 'standard'}
            onClick={() => selectMap(undefined)}
          >
            Стандартная карта
          </button>
          <button
            type="button"
            className="match-button"
            aria-pressed={panel === 'library'}
            onClick={() => setPanel('library')}
          >
            Мои карты
          </button>
          <button
            type="button"
            className="match-button"
            aria-pressed={panel === 'create'}
            onClick={() => setPanel('create')}
          >
            Создать карту
          </button>
          <button
            type="button"
            className="match-button"
            aria-pressed={panel === 'selected'}
            onClick={() => setPanel('selected')}
          >
            Выбранная карта
          </button>
        </fieldset>
        <div className="match-round-map-workspace">
          {panel === 'create' || panel === 'edit' ? (
            <MapEditor
              key={panel}
              mode="match"
              initial={panel === 'edit' ? editSource : undefined}
              capacity={data.capacity}
              onApply={selectMap}
            />
          ) : panel === 'library' ? (
            <MapLibrary capacity={data.capacity} onSelect={selectMap} />
          ) : displayedMap ? (
            <div className="match-round-map-card">
              {panel === 'preview' && dirty && (
                <p className="match-muted match-round-map-card-note">
                  Карта ещё не сохранена
                </p>
              )}
              <MapCard map={displayedMap} />
              <button
                type="button"
                className="match-button"
                disabled={disabled}
                onClick={() => {
                  setEditSource(displayedMap)
                  setPanel('edit')
                }}
              >
                Редактировать карту
              </button>
            </div>
          ) : (
            <div className="match-round-standard-map">
              <div
                className="map-grid"
                aria-hidden="true"
                style={
                  {
                    '--map-width':
                      panel === 'selected' ? data.board_size : size,
                    '--map-height':
                      panel === 'selected'
                        ? (data.board_height ?? data.board_size)
                        : size,
                  } as CSSProperties
                }
              />
              {panel === 'selected' ? (
                <dl className="match-round-map-summary">
                  <dt>Стандартная карта</dt>
                  <dd>
                    {data.board_size} × {data.board_height ?? data.board_size}
                  </dd>
                </dl>
              ) : (
                <fieldset
                  className="match-settings match-round-map-size"
                  disabled={disabled}
                >
                  <label>
                    <span>Размер карты</span>
                    <select
                      value={size}
                      onChange={(event) => setSize(Number(event.target.value))}
                    >
                      {boardSizes.map((value) => (
                        <option key={value} value={value}>
                          {value} × {value}
                        </option>
                      ))}
                    </select>
                  </label>
                </fieldset>
              )}
            </div>
          )}
        </div>
      </section>
      <div className="match-round-map-save">
        <button
          type="submit"
          className="match-button is-primary"
          disabled={disabled || !dirty || !canSave}
        >
          {mapOnly ? 'Сохранить карту' : 'Сохранить настройки'}
        </button>
      </div>
    </form>
  )
}
