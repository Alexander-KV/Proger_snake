import { useState } from 'react'
import NumberField from '../components/NumberField'
import { MapLibrary } from '../maps/MapLibrary'
import MapEditor, { SelectedMap } from '../maps/MapEditor'
import {
  snakeLimit,
  standardBoardSizes,
  type PreparedMap,
} from '../training/api'
import type { MatchLobbyData } from './socket'

export default function NextRoundSettings({
  data,
  disabled,
  onSave,
  onCancel,
}: {
  data: MatchLobbyData
  disabled: boolean
  onSave: (settings: object) => Promise<void>
  onCancel: () => void
}) {
  const [panel, setPanel] = useState<'settings' | 'library' | 'editor'>(
    'settings',
  )
  const [map, setMap] = useState<PreparedMap | null>(data.editable_map)
  const boardSizes = standardBoardSizes.filter(
    (value) => snakeLimit(value, value) >= data.capacity,
  )
  const [size, setSize] = useState(
    boardSizes.includes(data.board_size) ? data.board_size : 24,
  )
  const [ticks, setTicks] = useState<number | ''>(data.tick_limit)
  const [minutes, setMinutes] = useState<number | ''>(data.preparation_minutes)

  const mapOnly = data.status !== 'break'

  function selectMap(value: PreparedMap | undefined) {
    setMap(value ?? null)
    setPanel('settings')
  }

  return (
    <>
      <h2>
        {mapOnly ? 'Карта' : 'Настройки'} раунда{' '}
        {data.round_number + (mapOnly ? 0 : 1)}
      </h2>
      {panel === 'editor' ? (
        <MapEditor
          mode="match"
          initial={map ?? undefined}
          capacity={data.capacity}
          onApply={selectMap}
          onCancel={() => setPanel('settings')}
        />
      ) : panel === 'library' ? (
        <>
          <MapLibrary capacity={data.capacity} onSelect={selectMap} />
          <button className="match-button" onClick={() => setPanel('settings')}>
            Назад
          </button>
        </>
      ) : (
        <form
          className="match-round-map-form"
          onSubmit={async (event) => {
            event.preventDefault()
            if (disabled || (!mapOnly && (ticks === '' || minutes === '')))
              return
            await onSave({
              map_draft: map?.draft ?? null,
              board_size: size,
              ...(!mapOnly && {
                tick_limit: ticks,
                preparation_minutes: minutes,
              }),
            })
          }}
        >
          <fieldset className="match-settings" disabled={disabled}>
            {!mapOnly && (
              <>
                <NumberField
                  label="Лимит тиков"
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
              </>
            )}
            {map ? (
              <SelectedMap map={map} />
            ) : (
              <label>
                <span>Размер стандартной карты</span>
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
            )}
          </fieldset>
          <div className="map-toolbar">
            <button
              type="button"
              className="match-button"
              onClick={() => setPanel('editor')}
            >
              {map ? 'Редактировать карту' : 'Создать карту'}
            </button>
            <button
              type="button"
              className="match-button"
              onClick={() => setPanel('library')}
            >
              Мои карты
            </button>
            {map && (
              <button
                type="button"
                className="match-button"
                onClick={() => setMap(null)}
              >
                Стандартная карта
              </button>
            )}
          </div>
          <div className="match-actions">
            <button type="button" className="match-button" onClick={onCancel}>
              Вернуть предыдущую карту
            </button>
            <button
              type="submit"
              className="match-button is-primary"
              disabled={disabled}
            >
              {mapOnly ? 'Сохранить карту для раунда' : 'Сохранить настройки'}
            </button>
          </div>
        </form>
      )}
    </>
  )
}
