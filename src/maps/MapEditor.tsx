import ModalDialog from '../components/ModalDialog'
import NumberField from '../components/NumberField'
import { useEffect, useId, useRef, useState } from 'react'
import type { Cell } from '../matches/socket'
import {
  defaultConfig,
  snakeLimit,
  trainingRequest,
  type Config,
  type MapObject,
  type Placement,
  type PreparedMap,
} from '../training/api'
import MapPreview, { MapDetails, MapMarker } from './MapPreview'
import { objectNames, placements } from './mapObjects'

const counts = {
  obstacle: 'obstacles',
  water: 'water',
  normal: 'normal',
  gold: 'gold',
  poison: 'poison',
  shield: 'shields',
} as const

const countKeys = Object.values(counts)

const editorTabs = [
  ['general', 'Общее'],
  ['generation', 'Генерация карты'],
  ['manual', 'Ручное создание'],
] as const

const matchEditorTabs = [
  ['general', 'Общее'],
  ['generation', 'Редактор'],
] as const

const densities = [
  ['more', 'Больше', 3],
  ['normal', 'Нормально', 1],
  ['less', 'Меньше', 0.4],
  ['none', 'Убрать', 0],
] as const

type Density = (typeof densities)[number][0]
type CountKey = (typeof countKeys)[number]
type DensitySettings = Partial<Record<CountKey, Density>>

function getMatchGenerationConfig(config: Config, settings: DensitySettings) {
  const normalWeight = countKeys.reduce(
    (sum, key) => sum + defaultConfig[key],
    0,
  )
  const weights = countKeys.map((key) => {
    const density = settings[key] ?? 'normal'
    const multiplier = densities.find(([id]) => id === density)?.[2] ?? 1
    return defaultConfig[key] * multiplier
  })
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  const freeCells = config.width * config.height - config.snake_count * 3
  const budget = freeCells * 0.18 * Math.sqrt(totalWeight / normalWeight)
  const next = { ...config }

  countKeys.forEach((key, index) => {
    const weight = weights[index]
    next[key] = weight
      ? Math.max(1, Math.round((budget * weight) / totalWeight))
      : 0
  })

  return next
}

const toolHelp: Record<MapObject | 'erase', string> = {
  obstacle: 'При столкновении с препятствием змейка погибает.',
  water:
    'В воде шаг змейки занимает два такта. Со щитом она проходит воду за один такт.',
  normal: 'Яблоко даёт 10 очков и удлиняет змейку на одну клетку.',
  gold: 'Золотая еда даёт 30 очков и удлиняет змейку на одну клетку.',
  poison:
    'Яд укорачивает змейку на одну клетку. Змейка длиной в две клетки погибает, если у неё нет щита.',
  shield:
    'На 10 тактов защищает от замедления в воде. Первый яд поглощается и снимает щит.',
  erase: 'Убирает объекты с клеток, по которым вы проводите ластиком.',
}

type MapEdit = {
  map: PreparedMap | undefined
  objects: Placement[]
  config: Config
}

export default function MapEditor({
  initial,
  capacity,
  mode = 'library',
  onApply,
  onCancel,
}: {
  initial?: PreparedMap
  capacity?: number
  mode?: 'library' | 'match'
  onApply?: (map: PreparedMap) => void
  onCancel?: () => void
}) {
  const matchMode = mode === 'match'
  const tabs = matchMode ? matchEditorTabs : editorTabs
  const [densitySettings, setDensitySettings] = useState<DensitySettings>({})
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
  const [hasGenerated, setHasGenerated] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<MapEdit[]>([])
  const [undone, setUndone] = useState<MapEdit[]>([])
  const tabId = useId()
  const helpDialog = useRef<HTMLDialogElement>(null)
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
            'Не удалось открыть пустую карту. Попробуйте очистить карту или запустить генерацию.',
          )
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })
    return () => controller.abort()
  }, [initial, startingConfig])

  const generatesValid =
    matchMode ||
    countKeys.every(
      (key) =>
        Number.isInteger(config[key]) &&
        config[key] >= 0 &&
        config[key] <= 1024,
    )
  const dimensionsValid = [config.width, config.height].every(
    (value) => Number.isInteger(value) && value >= 8 && value <= 32,
  )
  const maxStarts = dimensionsValid
    ? snakeLimit(config.width, config.height)
    : 0
  const minStarts = capacity ?? 2
  const startsValid =
    config.snake_count >= minStarts && config.snake_count <= maxStarts
  const generationDisabled =
    busy || !dimensionsValid || !generatesValid || !startsValid
  const awaitingFirstGeneration = matchMode && !initial && !hasGenerated
  const objectConfig = { ...config }
  for (const key of countKeys) objectConfig[key] = 0
  for (const item of objects) objectConfig[counts[item.kind]] += 1
  const draft =
    map &&
    dimensionsValid &&
    map.arena.width === config.width &&
    map.arena.height === config.height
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
    if (busy) return
    const next = { ...config, [key]: value === '' ? NaN : value }
    const { width, height } = next
    if (
      ![width, height].every(
        (size) => Number.isInteger(size) && size >= 8 && size <= 32,
      )
    ) {
      setConfig(next)
      return
    }
    const limit = snakeLimit(width, height)
    if (limit < minStarts) {
      setConfig(next)
      setError(`Для ${minStarts} стартовых позиций увеличьте карту.`)
      return
    }
    if (map?.arena.width === width && map.arena.height === height) {
      setConfig({ ...next, snake_count: map.arena.snakes.length })
      setError('')
      return
    }
    updateLayout({ ...next, snake_count: Math.min(next.snake_count, limit) })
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

  function updateLayout(next: Config) {
    void request(async () => {
      const layout = await trainingRequest<PreparedMap>('/maps/clear', {
        method: 'POST',
        body: {
          config: {
            ...objectConfig,
            width: next.width,
            height: next.height,
            snake_count: next.snake_count,
          },
          seed: map?.draft.seed,
          random_starts: true,
        },
      })
      const reserved = new Set(layout.reserved?.map(String))
      remember()
      setConfig(next)
      setMap({ ...layout, id: map?.id, name: map?.name, bots: map?.bots })
      setObjects(
        objects.filter(
          ({ cell: [x, y] }) =>
            x < next.width && y < next.height && !reserved.has(String([x, y])),
        ),
      )
    })
  }

  function prepare(kind: 'generate' | 'clear') {
    if (
      !dimensionsValid ||
      !startsValid ||
      (kind === 'generate' && !generatesValid)
    )
      return
    void request(async () => {
      const generationConfig = matchMode
        ? getMatchGenerationConfig(config, densitySettings)
        : config
      const result = await trainingRequest<PreparedMap>(`/maps/${kind}`, {
        method: 'POST',
        body: { config: kind === 'generate' ? generationConfig : objectConfig },
      })
      remember()
      setMap({ ...result, id: map?.id, name: map?.name, bots: map?.bots })
      setObjects(placements(result.arena))
      if (kind === 'generate') setHasGenerated(true)
      setNotice(kind === 'clear' ? 'Карта очищена.' : 'Карта сгенерирована.')
    })
  }

  function paint(cells: Cell[], continuation = false, tool = brush) {
    if (!continuation) strokeChanged.current = false
    if (!map || busy || !dimensionsValid) return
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

  function renderTools(generation = false) {
    const tools = {
      erase: {
        label: 'Ластик',
        disabled: !map || busy || !dimensionsValid,
        action: () => setBrush('erase'),
      },
      undo: {
        label: 'Отмена правки',
        disabled: busy || !history.length,
        action: undo,
      },
      redo: {
        label: 'Повтор правки',
        disabled: busy || !undone.length,
        action: redo,
      },
      clear: {
        label: 'Очистить карту',
        disabled: busy || !dimensionsValid || !startsValid,
        action: () => prepare('clear'),
      },
      reset: {
        label: 'Сбросить количество объектов',
        disabled:
          busy ||
          (matchMode
            ? countKeys.every(
                (key) => (densitySettings[key] ?? 'normal') === 'normal',
              )
            : countKeys.every((key) => config[key] === defaultConfig[key])),
        action: () => {
          if (matchMode) {
            setDensitySettings({})
            return
          }
          setConfig((current) => {
            const next = { ...current }
            for (const key of countKeys) next[key] = defaultConfig[key]
            return next
          })
        },
      },
      generate: {
        label: 'Перегенерировать карту',
        disabled: generationDisabled || awaitingFirstGeneration,
        action: () => prepare('generate'),
      },
    }
    const order = generation
      ? (['redo', 'undo', 'generate', 'clear', 'reset'] as const)
      : (['erase', 'undo', 'redo', 'clear'] as const)

    return (
      <div
        className="map-edit-actions"
        role="group"
        aria-label="Служебные инструменты"
      >
        {order.map((kind) => {
          const { label, disabled, action } = tools[kind]
          return (
            <button
              key={kind}
              type="button"
              className="match-button"
              title={label}
              aria-label={label}
              disabled={disabled}
              onClick={action}
              aria-pressed={kind === 'erase' ? brush === 'erase' : undefined}
            >
              <ToolIcon kind={kind} />
            </button>
          )
        })}
      </div>
    )
  }

  const helpButton = (
    <button
      type="button"
      className="match-button"
      aria-haspopup="dialog"
      onClick={() => helpDialog.current?.showModal()}
    >
      Справка
    </button>
  )
  const generationHelp = activeTab === 'generation'

  return (
    <div className={`map-editor${matchMode ? ' map-editor-match' : ''}`}>
      <div className="map-editor-board">
        {map ? (
          <fieldset
            disabled={busy || !dimensionsValid || !startsValid}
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
        <div className="map-editor-tab-row">
          <div
            className="preparation-tabs"
            role="tablist"
            aria-label="Настройки карты"
          >
            {tabs.map(([id, label], index) => (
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
                    tabs[(index + offset + tabs.length) % tabs.length]
                  setActiveTab(next)
                  document.getElementById(tabId + '-tab-' + next)?.focus()
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {matchMode && generationHelp && helpButton}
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
          className="map-tool-section"
          role="tabpanel"
          id={tabId + '-generation'}
          aria-labelledby={tabId + '-tab-generation'}
          hidden={activeTab !== 'generation'}
        >
          {activeTab === 'generation' && (
            <>
              {!matchMode && helpButton}
              <div className="match-setup-panel map-panel-tools">
                <div className="map-generation-fields">
                  <fieldset
                    disabled={busy}
                    className="map-editor-fields match-settings"
                  >
                    {Object.entries(counts).map(([kind, key]) => {
                      const object = kind as MapObject
                      const label = objectNames[object]
                      const marker = <MapMarker kind={object} />
                      return matchMode ? (
                        <label key={key}>
                          <span className="map-density-label">
                            {label} {marker}
                          </span>
                          <select
                            value={densitySettings[key] ?? 'normal'}
                            onChange={(event) =>
                              setDensitySettings({
                                ...densitySettings,
                                [key]: event.target.value as Density,
                              })
                            }
                          >
                            {densities.map(([id, name]) => (
                              <option key={id} value={id}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <NumberField
                          key={key}
                          label={label}
                          icon={marker}
                          min={0}
                          max={1024}
                          value={
                            Number.isFinite(config[key]) ? config[key] : ''
                          }
                          onValueChange={(value) =>
                            setConfig({
                              ...config,
                              [key]: value === '' ? NaN : value,
                            })
                          }
                        />
                      )
                    })}
                    <label>
                      <span>Стартовые позиции</span>
                      <select
                        value={config.snake_count}
                        disabled={!dimensionsValid || maxStarts < minStarts}
                        onChange={(event) =>
                          updateLayout({
                            ...config,
                            snake_count: Number(event.target.value),
                          })
                        }
                      >
                        {!startsValid && (
                          <option value={config.snake_count} disabled>
                            {config.snake_count}
                          </option>
                        )}
                        {Array.from(
                          { length: Math.max(0, maxStarts - minStarts + 1) },
                          (_, index) => minStarts + index,
                        ).map((count) => (
                          <option key={count}>{count}</option>
                        ))}
                      </select>
                    </label>
                  </fieldset>
                  {matchMode && (
                    <button
                      type="button"
                      className="match-button is-primary"
                      disabled={generationDisabled || !awaitingFirstGeneration}
                      onClick={() => prepare('generate')}
                    >
                      Сгенерировать карту
                    </button>
                  )}
                </div>
                {renderTools(true)}
              </div>
            </>
          )}
        </section>
        {!matchMode && (
          <section
            className="map-tool-section"
            role="tabpanel"
            id={tabId + '-manual'}
            aria-labelledby={tabId + '-tab-manual'}
            hidden={activeTab !== 'manual'}
          >
            {activeTab === 'manual' && (
              <>
                {helpButton}
                <div className="match-setup-panel map-panel-tools">
                  <fieldset
                    disabled={!map || busy || !dimensionsValid}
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
                  {renderTools()}
                </div>
              </>
            )}
          </section>
        )}
        <ModalDialog
          ref={helpDialog}
          className="auth-dialog map-help-dialog"
          aria-labelledby={tabId + '-help-title'}
        >
          <h2 id={tabId + '-help-title'}>
            {matchMode
              ? 'Редактор карты'
              : generationHelp
                ? 'Генерация карты'
                : 'Ручное создание карты'}
          </h2>
          {generationHelp ? (
            <ul>
              <li>
                {matchMode
                  ? 'Выберите плотность для каждого объекта. При увеличении его доли другим объектам достанется меньше клеток. «Убрать» исключает объект, а кнопка сброса возвращает для всех «Нормально».'
                  : 'Укажите количество объектов и стартовых позиций. Кнопка сброса возвращает стандартное количество объектов.'}
              </li>
              {matchMode && (
                <li>
                  Для первой генерации новой карты нажмите «Сгенерировать
                  карту». После успешной генерации кнопка станет недоступна.
                </li>
              )}
              <li>
                Нажмите кнопку с круговой стрелкой, чтобы получить новую
                раскладку. Корзина очищает карту, а стрелки отменяют и повторяют
                правки.
              </li>
              {!matchMode && (
                <li>
                  После генерации откройте «Ручное создание», чтобы добавить,
                  заменить или убрать объекты на той же карте.
                </li>
              )}
            </ul>
          ) : (
            <ul>
              <li>
                Выберите объект и поставьте его левой кнопкой мыши. Удерживайте
                кнопку, чтобы заполнить несколько клеток.
              </li>
              <li>
                Правая кнопка мыши стирает объекты. Ластик позволяет стирать
                левой кнопкой.
              </li>
              <li>
                С клавиатуры выберите клетку стрелками и примените инструмент
                клавишей Enter или пробелом.
              </li>
              <li>
                Стартовые клетки и клетки первого хода защищены. Кнопки со
                стрелками отменяют и повторяют правки. Корзина убирает все
                объекты с карты.
              </li>
            </ul>
          )}
        </ModalDialog>
        {activeTab === 'manual' && (
          <p className="match-muted" role="status">
            {toolHelp[brush]}
          </p>
        )}
        {error && (
          <p className="match-error" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {(onCancel || onApply) && (
          <div className="match-actions map-editor-footer">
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

function ToolIcon({
  kind,
}: {
  kind: 'erase' | 'undo' | 'redo' | 'generate' | 'clear' | 'reset'
}) {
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
      ) : kind === 'clear' ? (
        <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />
      ) : kind === 'reset' ? (
        <path d="M5 6h9M5 11h6M5 16h4m10-5v4h-4m4 0-1-1a4 4 0 1 0 0 5" />
      ) : kind === 'generate' ? (
        <path d="M20 5v5h-5M4 19v-5h5M5 9a8 8 0 0 1 13-3l2 4M4 14l2 4a8 8 0 0 0 13-3" />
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
