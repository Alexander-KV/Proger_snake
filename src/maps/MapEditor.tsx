import NumberField from '../components/NumberField'
import { useEffect, useId, useRef, useState } from 'react'
import type { Cell } from '../matches/socket'
import {
  defaultConfig,
  trainingRequest,
  type Config,
  type MapObject,
  type Placement,
  type PreparedMap,
} from '../training/api'
import MapPreview, { MapDetails, MapMarker } from './MapPreview'
import { objectNames, placements, resizeLayout } from './mapObjects'

const counts = {
  obstacle: 'obstacles',
  water: 'water',
  normal: 'normal',
  gold: 'gold',
  poison: 'poison',
  shield: 'shields',
} as const

const editorTabs = [
  ['general', 'Общее'],
  ['generation', 'Генерация карты'],
  ['manual', 'Ручное создание'],
] as const

type MapEdit = {
  map: PreparedMap | undefined
  objects: Placement[]
  config: Config
}

export default function MapEditor({
  initial,
  capacity,
  onApply,
  onCancel,
}: {
  initial?: PreparedMap
  capacity?: number
  onApply?: (map: PreparedMap) => void
  onCancel?: () => void
}) {
  const [map, setMap] = useState(initial)
  const [objects, setObjects] = useState(() =>
    initial ? placements(initial.arena) : [],
  )
  const [startingConfig] = useState<Config>(() => ({
    ...defaultConfig,
    width: 24,
    height: 24,
    snake_count: capacity ?? 2,
  }))
  const [config, setConfig] = useState(initial?.draft.config ?? startingConfig)
  const [name, setName] = useState(initial?.name ?? '')
  const [brush, setBrush] = useState<MapObject | 'erase'>('obstacle')
  const [busy, setBusy] = useState(!initial)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<MapEdit[]>([])
  const [undone, setUndone] = useState<MapEdit[]>([])
  const tabId = useId()
  const [activeTab, setActiveTab] =
    useState<(typeof editorTabs)[number][0]>('general')
  const strokeChanged = useRef(false)
  useEffect(() => {
    if (initial) return
    const controller = new AbortController()
    trainingRequest<PreparedMap>('/maps/clear', {
      method: 'POST',
      body: { config: startingConfig },
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setMap(result)
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            'Не удалось открыть пустую карту. Попробуйте очистить или перегенерировать карту.',
          )
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })
    return () => controller.abort()
  }, [initial, startingConfig])

  const generatesValid = Object.values(counts).every(
    (key) =>
      Number.isInteger(config[key]) && config[key] >= 0 && config[key] <= 1024,
  )
  const dimensionsValid = [config.width, config.height].every(
    (value) => Number.isInteger(value) && value >= 8 && value <= 32,
  )
  const layoutChanged =
    !!map && map.draft.config.snake_count !== config.snake_count
  const objectConfig = { ...config }
  for (const key of Object.values(counts)) objectConfig[key] = 0
  for (const item of objects) objectConfig[counts[item.kind]] += 1
  const draft =
    map && dimensionsValid && !layoutChanged
      ? { ...map.draft, config: objectConfig, objects, cleared: false }
      : undefined

  function captureEdit(): MapEdit {
    return {
      map,
      objects,
      config: map
        ? {
            ...config,
            width: map.arena.width,
            height: map.arena.height,
            snake_count: map.arena.snakes.length,
          }
        : config,
    }
  }

  function remember() {
    const edit = captureEdit()
    setHistory((stack) => [...stack.slice(-49), edit])
    setUndone([])
    setNotice('')
  }

  function resizeMap(key: 'width' | 'height', value: number | '') {
    const next = { ...config, [key]: value === '' ? NaN : value }
    setConfig(next)
    const { width, height } = next
    if (
      !map ||
      ![width, height].every(
        (size) => Number.isInteger(size) && size >= 8 && size <= 32,
      )
    )
      return
    const resized = resizeLayout(map, width, height)
    if (resized === map) return
    const reserved = new Set(resized.reserved?.map(String))
    remember()
    setMap(resized)
    setObjects(
      objects.filter(
        ({ cell: [x, y] }) =>
          x < width && y < height && !reserved.has(String([x, y])),
      ),
    )
  }

  function restoreEdit(edit: MapEdit) {
    setMap(edit.map)
    setObjects(edit.objects)
    setConfig(edit.config)
    setError('')
    setNotice('')
  }

  function undo() {
    const previous = history.at(-1)
    if (!previous) return
    const current = captureEdit()
    setUndone((stack) => [...stack, current])
    setHistory(history.slice(0, -1))
    restoreEdit(previous)
  }

  function redo() {
    const next = undone.at(-1)
    if (!next) return
    const current = captureEdit()
    setHistory((stack) => [...stack, current])
    setUndone(undone.slice(0, -1))
    restoreEdit(next)
  }

  async function request(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось обработать карту.',
      )
    } finally {
      setBusy(false)
    }
  }

  function prepare(kind: 'generate' | 'clear') {
    if (!dimensionsValid || (kind === 'generate' && !generatesValid)) return
    void request(async () => {
      const result = await trainingRequest<PreparedMap>(`/maps/${kind}`, {
        method: 'POST',
        body: { config: kind === 'generate' ? config : objectConfig },
      })
      remember()
      setMap({ ...result, id: map?.id, name: map?.name, bots: map?.bots })
      setObjects(placements(result.arena))
      setNotice(kind === 'clear' ? 'Карта очищена.' : 'Карта сгенерирована.')
    })
  }

  function paint(cells: Cell[], continuation = false, tool = brush) {
    if (!continuation) strokeChanged.current = false
    if (!map || busy || !dimensionsValid || layoutChanged) return
    const locked = new Set(map.reserved?.map(String))
    const placed = new Map(objects.map((item) => [String(item.cell), item]))
    let changed = false
    for (const cell of cells) {
      const key = String(cell)
      if (locked.has(key)) continue
      if (tool === 'erase') {
        changed = placed.delete(key) || changed
      } else if (placed.get(key)?.kind !== tool) {
        placed.set(key, { cell, kind: tool })
        changed = true
      }
    }
    if (!changed) return
    if (!strokeChanged.current) {
      remember()
      strokeChanged.current = true
    }
    setObjects([...placed.values()])
  }

  function save() {
    if (!draft || !name.trim()) return
    void request(async () => {
      const id = map?.id
      const result = await trainingRequest<PreparedMap>(
        id ? `/maps/${id}` : '/maps',
        {
          method: id ? 'PUT' : 'POST',
          body: {
            name,
            draft,
            ...(map?.bots?.length === config.snake_count - 1
              ? { bots: map.bots }
              : {}),
          },
        },
      )
      setMap(result)
      setHistory([])
      setUndone([])
      setNotice('Карта сохранена в «Моих картах».')
    })
  }

  return (
    <div className="map-editor">
      <div className="map-editor-board">
        {map ? (
          <fieldset
            disabled={busy || !dimensionsValid || layoutChanged}
            className="map-paint"
          >
            <MapPreview
              arena={map.arena}
              objects={objects}
              reserved={map.reserved}
              onPaint={
                activeTab === 'manual'
                  ? (cells, continuation, erase) =>
                      paint(cells, continuation, erase ? 'erase' : brush)
                  : undefined
              }
            />
            {activeTab === 'manual' && (
              <p className="match-muted">
                Удерживайте левую кнопку, чтобы рисовать, или правую, чтобы
                стирать. Стартовые клетки и первый ход защищены.
              </p>
            )}
          </fieldset>
        ) : busy ? (
          <p role="status">Подготавливаем карту…</p>
        ) : null}
      </div>
      <div className="map-editor-controls">
        <div
          className="preparation-tabs"
          role="tablist"
          aria-label="Настройки карты"
        >
          {editorTabs.map(([id, label], index) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={tabId + '-tab-' + id}
              aria-controls={tabId + '-' + id}
              aria-selected={activeTab === id}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setActiveTab(id)}
              onKeyDown={(event) => {
                const offsets = { ArrowLeft: -1, ArrowRight: 1 }
                const offset = offsets[event.key as keyof typeof offsets]
                if (!offset) return
                event.preventDefault()
                const [next] =
                  editorTabs[
                    (index + offset + editorTabs.length) % editorTabs.length
                  ]
                setActiveTab(next)
                document.getElementById(tabId + '-tab-' + next)?.focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <section
          className="match-setup-panel map-tool-section"
          role="tabpanel"
          id={tabId + '-general'}
          aria-labelledby={tabId + '-tab-general'}
          hidden={activeTab !== 'general'}
        >
          {activeTab === 'general' && (
            <>
              <fieldset
                disabled={busy}
                className="map-editor-fields match-settings"
              >
                {(
                  [
                    ['width', 'Ширина', 8, 32],
                    ['height', 'Высота', 8, 32],
                  ] as const
                ).map(([key, label, min, max]) => (
                  <NumberField
                    key={key}
                    label={label}
                    min={min}
                    max={max}
                    value={Number.isFinite(config[key]) ? config[key] : ''}
                    onValueChange={(value) => resizeMap(key, value)}
                  />
                ))}
                <label>
                  <span>Название карты</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
              </fieldset>
              <button
                type="button"
                className="match-button"
                disabled={busy || !draft || !name.trim()}
                onClick={save}
              >
                {map?.id ? 'Сохранить изменения' : 'Сохранить в мои карты'}
              </button>
            </>
          )}
        </section>
        <section
          className="match-setup-panel map-tool-section"
          role="tabpanel"
          id={tabId + '-generation'}
          aria-labelledby={tabId + '-tab-generation'}
          hidden={activeTab !== 'generation'}
        >
          {activeTab === 'generation' && (
            <>
              <fieldset
                disabled={busy}
                className="map-editor-fields match-settings"
              >
                {Object.entries(counts)
                  .map(
                    ([kind, key]) =>
                      [key, objectNames[kind as MapObject], 0, 1024] as const,
                  )
                  .map(([key, label, min, max]) => (
                    <NumberField
                      key={key}
                      label={label}
                      min={min}
                      max={max}
                      value={Number.isFinite(config[key]) ? config[key] : ''}
                      onValueChange={(value) =>
                        setConfig({
                          ...config,
                          [key]: value === '' ? NaN : value,
                        })
                      }
                    />
                  ))}
                <label>
                  <span>Стартовые позиции</span>
                  <select
                    value={config.snake_count}
                    onChange={(event) =>
                      setConfig({
                        ...config,
                        snake_count: Number(event.target.value),
                      })
                    }
                  >
                    {[2, 3, 4]
                      .filter((count) => count >= (capacity ?? 2))
                      .map((count) => (
                        <option key={count}>{count}</option>
                      ))}
                  </select>
                </label>
              </fieldset>
              <div className="map-toolbar">
                <button
                  type="button"
                  className="match-button"
                  disabled={busy || !dimensionsValid || !generatesValid}
                  onClick={() => prepare('generate')}
                >
                  Перегенерировать карту
                </button>
                <button
                  type="button"
                  className="match-button"
                  disabled={busy || !dimensionsValid}
                  onClick={() => prepare('clear')}
                >
                  Очистить карту
                </button>
              </div>
            </>
          )}
        </section>
        <section
          className="match-setup-panel map-tool-section"
          role="tabpanel"
          id={tabId + '-manual'}
          aria-labelledby={tabId + '-tab-manual'}
          hidden={activeTab !== 'manual'}
        >
          {activeTab === 'manual' && (
            <div className="map-manual-tools">
              <fieldset
                disabled={!map || busy || !dimensionsValid || layoutChanged}
                className="map-brush"
              >
                {Object.entries(objectNames).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    className="match-button"
                    aria-pressed={brush === kind}
                    onClick={() => setBrush(kind as MapObject)}
                  >
                    {kind === 'normal' ? 'Яблоко' : label}
                    <MapMarker kind={kind} />
                  </button>
                ))}
              </fieldset>
              <div
                className="map-edit-actions"
                role="group"
                aria-label="Служебные инструменты"
              >
                <button
                  type="button"
                  className="match-button"
                  title="Ластик"
                  aria-label="Ластик"
                  disabled={!map || busy || !dimensionsValid || layoutChanged}
                  aria-pressed={brush === 'erase'}
                  onClick={() => setBrush('erase')}
                >
                  <ToolIcon kind="erase" />
                </button>
                <button
                  type="button"
                  className="match-button"
                  title="Отмена правки"
                  aria-label="Отмена правки"
                  disabled={busy || !history.length}
                  onClick={undo}
                >
                  <ToolIcon kind="undo" />
                </button>
                <button
                  type="button"
                  className="match-button"
                  title="Повтор правки"
                  aria-label="Повтор правки"
                  disabled={busy || !undone.length}
                  onClick={redo}
                >
                  <ToolIcon kind="redo" />
                </button>
              </div>
            </div>
          )}
        </section>
        {layoutChanged && (
          <p className="match-muted">
            Чтобы применить новое число стартовых позиций, перегенерируйте карту
            во вкладке «Генерация карты» или очистите её во вкладке «Ручное
            создание».
          </p>
        )}
        {error && (
          <p className="match-error" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {(onCancel || onApply) && (
          <div className="map-toolbar">
            {onCancel && (
              <button
                type="button"
                className="match-button"
                disabled={busy}
                onClick={onCancel}
              >
                Отмена
              </button>
            )}
            {onApply && (
              <button
                type="button"
                className="match-button is-primary"
                disabled={busy || !draft}
                onClick={() => {
                  if (!map || !draft) return
                  const arena = {
                    ...map.arena,
                    obstacles: [] as Cell[],
                    water: [] as Cell[],
                    food: [] as PreparedMap['arena']['food'],
                    poison: [] as Cell[],
                    powerups: [] as PreparedMap['arena']['powerups'],
                  }
                  for (const { cell, kind } of objects) {
                    switch (kind) {
                      case 'obstacle':
                        arena.obstacles.push(cell)
                        break
                      case 'water':
                        arena.water.push(cell)
                        break
                      case 'poison':
                        arena.poison.push(cell)
                        break
                      case 'shield':
                        arena.powerups.push({ cell, kind })
                        break
                      default:
                        arena.food.push({ cell, kind })
                    }
                  }
                  onApply({
                    ...map,
                    arena,
                    draft,
                    name: name.trim() || 'Своя карта',
                  })
                }}
              >
                Использовать карту
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function SelectedMap({ map }: { map: PreparedMap }) {
  return (
    <div className="map-selected">
      <MapPreview arena={map.arena} />
      <div>
        <strong>{map.name}</strong>
        <MapDetails arena={map.arena} />
      </div>
    </div>
  )
}

function ToolIcon({ kind }: { kind: 'erase' | 'undo' | 'redo' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'erase' ? (
        <path d="m8 19-4-4a2 2 0 0 1 0-3l8-8a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-7 7H8Zm0-11 9 9M12 19h9" />
      ) : (
        <path
          transform={
            kind === 'redo' ? 'translate(24 0) scale(-1 1)' : undefined
          }
          d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3"
        />
      )}
    </svg>
  )
}
