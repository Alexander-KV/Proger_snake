import { useId, useState } from 'react'
import { mapObjects } from '../arena/mapSettings'
import { ArenaBoard } from './ArenaBoard'
import type { Bot, Config, PreparedMap } from './api'
import type { Brush } from './mapDraft'
import type useMapEditor from './useMapEditor'

export default function MapEditor({
  editor,
  config,
  configValid,
  changed,
  bots,
  disabled = false,
  onLoad,
}: {
  editor: ReturnType<typeof useMapEditor>
  config: Config
  configValid: boolean
  changed: boolean
  bots?: Bot[]
  disabled?: boolean
  onLoad: (map: PreparedMap) => void
}) {
  const { map, options, busy, error, notice } = editor
  const [brush, setBrush] = useState<Brush>('obstacle')
  const [name, setName] = useState(map?.name ?? '')
  const [selectedId, setSelectedId] = useState(map?.id?.toString() ?? '')
  const toolId = useId()
  const libraryId = useId()
  const blocked = busy || disabled
  const paintDisabled = blocked || changed

  async function load() {
    const saved = await editor.load(Number(selectedId))
    if (saved) {
      setName(saved.name ?? '')
      onLoad(saved)
    }
  }

  async function save() {
    const saved = await editor.save(name, bots)
    if (saved && saved.id !== null) setSelectedId(String(saved.id))
  }

  return (
    <div className="map-editor">
      <div className="match-actions">
        <button
          type="button"
          className="match-button"
          disabled={blocked || !configValid}
          onClick={() => void editor.prepare(config, 'generate')}
        >
          {map ? 'Перегенерировать карту' : 'Сгенерировать карту'}
        </button>
        <button
          type="button"
          className="match-button"
          disabled={blocked || !configValid}
          onClick={() => void editor.prepare(config, 'clear')}
        >
          Очистить карту
        </button>
      </div>
      {changed && (
        <p className="match-muted">
          Сгенерируйте или очистите карту, чтобы применить настройки.
        </p>
      )}
      {map && (
        <>
          <div className="map-tool">
            <label htmlFor={toolId}>Инструмент</label>
            <select
              id={toolId}
              value={brush}
              onChange={(event) => setBrush(event.target.value as Brush)}
              disabled={paintDisabled}
            >
              {mapObjects.map(({ marker, label }) => (
                <option key={marker} value={marker}>
                  {label}
                </option>
              ))}
              <option value="erase">Удалить объект</option>
            </select>
          </div>
          <p className="match-muted">
            Нажмите на клетку, чтобы поставить объект. Препятствия можно
            рисовать перетаскиванием. Стартовые клетки отмечены штриховкой.
          </p>
          <ArenaBoard
            arena={map.arena}
            animate={false}
            layout={map.draft.objects}
            paint={{
              reserved: map.reserved,
              brush,
              disabled: paintDisabled,
              onPaint: editor.paint,
            }}
          />
          <p className="match-muted">Seed {map.draft.seed}</p>
        </>
      )}
      <div className="training-map-actions">
        {map && (
          <>
            <label>
              Название карты
              <input
                value={name}
                maxLength={80}
                disabled={blocked}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  if (!paintDisabled && name.trim()) void save()
                }}
              />
            </label>
            <button
              type="button"
              className="match-button"
              disabled={paintDisabled || !name.trim()}
              onClick={() => void save()}
            >
              Сохранить карту
            </button>
          </>
        )}
        <div className="map-library-select">
          <label htmlFor={libraryId}>Сохранённые карты</label>
          <select
            id={libraryId}
            value={selectedId}
            disabled={blocked}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">Выберите карту</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="match-button"
          disabled={blocked || !selectedId}
          onClick={() => void load()}
        >
          Загрузить карту
        </button>
      </div>
      {error && (
        <p className="match-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="match-muted" role="status">
          {notice}
        </p>
      )}
    </div>
  )
}
