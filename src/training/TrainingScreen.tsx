import type { BlockProgram } from '../blocks/program'
import AlgorithmStatistics, {
  type AlgorithmSample,
} from './AlgorithmStatistics'
import NumberField from '../components/NumberField'
import { MapMarker } from '../maps/MapPreview'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from 'react'
import { ArenaBoard, ArenaResults } from './ArenaBoard'
import { arenaColors } from './arenaColors'
import {
  botNames,
  defaultConfig,
  maxSnakes,
  snakeLimit,
  trainingRequest,
  type Bot,
  type Config,
  type MapOption,
  type PreparedMap,
  type Run,
} from './api'

const testControlPaths = {
  play: 'm8 5 12 7-12 7Z',
  pause: 'M9 5v14m6-14v14',
  previous: 'M6 5v14m12-13L8 12l10 6Z',
  next: 'M18 5v14M6 6l10 6-10 6Z',
  restart: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  stop: 'M6 6h12v12H6z',
  save: 'M4 4h13l3 3v13H4zM8 4v5h8V4M8 20v-7h8v7',
  load: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  erase: 'm3 13 9-9 8 8-7 7H9zM8 8l9 9M13 19h8',
} as const

function TestControl({
  icon,
  label,
  primary,
  ...props
}: ComponentPropsWithoutRef<'button'> & {
  icon: keyof typeof testControlPaths
  label: string
  primary?: boolean
}) {
  return (
    <button
      type="button"
      className={`match-button training-control${primary ? ' is-primary' : ''}`}
      aria-label={label}
      title={label}
      {...props}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={testControlPaths[icon]} />
      </svg>
      <span>{label}</span>
    </button>
  )
}

const trainingTabs = [
  { id: 'settings', label: 'Настройки' },
  { id: 'maps', label: 'Карты' },
  { id: 'statistics', label: 'Статистика' },
] as const

const settings: {
  key: keyof Config
  label: string
  min: number
  max: number
  marker?: string
}[] = [
  { key: 'width', label: 'Ширина', min: 8, max: 32 },
  { key: 'height', label: 'Высота', min: 8, max: 32 },
  { key: 'tick_limit', label: 'Лимит тактов', min: 1, max: 1000 },
  {
    key: 'obstacles',
    label: 'Препятствия',
    min: 0,
    max: 1024,
    marker: 'obstacle',
  },
  { key: 'water', label: 'Вода', min: 0, max: 1024, marker: 'water' },
  {
    key: 'snake_count',
    label: 'Змейки',
    min: 2,
    max: maxSnakes,
    marker: 'head',
  },
  { key: 'normal', label: 'Обычная еда', min: 0, max: 1024, marker: 'normal' },
  { key: 'gold', label: 'Золотая еда', min: 0, max: 1024, marker: 'gold' },
  { key: 'poison', label: 'Яд', min: 0, max: 1024, marker: 'poison' },
  { key: 'shields', label: 'Щиты', min: 0, max: 1024, marker: 'shield' },
]

const botCycle: Bot[] = ['hunter', 'pathfinding', 'survival']
const initialBots = Array.from(
  { length: maxSnakes - 1 },
  (_, index) => botCycle[index % botCycle.length],
)

function deleteRun(id: string) {
  return trainingRequest<void>(`/runs/${id}`, { method: 'DELETE' })
}

function describe(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Не удалось выполнить действие.'
}

type SavedTraining = {
  map?: PreparedMap
  config: Config
  bots: Bot[]
  mapId: string
  name: string
  speed: number
  run?: Run
  reviewed?: Run
}

function loadTraining(storageKey?: string): Partial<SavedTraining> {
  if (!storageKey) return {}
  try {
    const saved: Partial<SavedTraining> | null = JSON.parse(
      localStorage.getItem(storageKey) ?? 'null',
    )
    return saved?.map?.draft && saved.map.arena ? saved : {}
  } catch {
    return {}
  }
}

import AlgorithmWarning from './AlgorithmWarning'
export default function TrainingScreen({
  source,
  modelId,
  blocks,
  teamId,
  snakeColor,
  snakeSkin,
  compact = false,
  hidden = false,
  storageKey,
}: {
  source?: string
  modelId?: number
  blocks?: BlockProgram
  teamId: number | string
  snakeColor: string | undefined
  snakeSkin: number | undefined
  compact?: boolean
  hidden?: boolean
  storageKey?: string
}) {
  const tabId = useId()
  const [detailsTab, setDetailsTab] =
    useState<(typeof trainingTabs)[number]['id']>('settings')
  const scrollToDetails = useRef(false)
  const detailsPanel = useRef<HTMLElement>(null)

  function selectDetailsTab(tab: typeof detailsTab) {
    if (tab === detailsTab) return
    scrollToDetails.current = true
    setDetailsTab(tab)
  }

  useLayoutEffect(() => {
    if (!scrollToDetails.current || !detailsPanel.current) return
    scrollToDetails.current = false
    const bottom =
      detailsPanel.current.getBoundingClientRect().bottom + window.scrollY
    const inset = parseFloat(
      getComputedStyle(document.documentElement).fontSize,
    )
    window.scrollTo({
      top: Math.max(0, bottom - window.innerHeight + inset),
      behavior: 'instant',
    })
  }, [detailsTab])

  const [topHeight, setTopHeight] = useState<number>()
  const resizeStart = useRef<{ y: number; height: number }>(null)
  const [saved] = useState(() => loadTraining(storageKey))
  const [map, setMap] = useState(saved.map)
  const [config, setConfig] = useState(saved.config ?? defaultConfig)
  const [bots, setBots] = useState(saved.bots ?? initialBots)
  const [maps, setMaps] = useState<MapOption[]>([])
  const [mapId, setMapId] = useState(saved.mapId ?? '')
  const [name, setName] = useState(saved.name ?? '')
  const [run, setRun] = useState(saved.run)
  const [recovery, setRecovery] = useState<
    'ready' | 'checking' | 'unavailable'
  >(saved.run && !saved.run.arena.finished ? 'checking' : 'ready')
  const statisticsKey = `snake-arena-training-statistics-${teamId}`
  const [samples, setSamples] = useState<AlgorithmSample[]>(() => {
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem(statisticsKey) ?? '[]',
      )
      return Array.isArray(saved) ? saved : []
    } catch {
      return []
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(statisticsKey, JSON.stringify(samples))
    } catch {
      // Статистика остаётся доступна до закрытия тренировки.
    }
  }, [samples, statisticsKey])
  const [frames, setFrames] = useState(
    () =>
      new Map(
        [saved.run, saved.reviewed].flatMap((frame) =>
          frame ? [[frame.arena.tick, frame] as const] : [],
        ),
      ),
  )
  const [reviewTick, setReviewTick] = useState(saved.reviewed?.arena.tick)
  const [stepMode, setStepMode] = useState(!!saved.run)
  const [playing, setPlaying] = useState(false)
  const [pausing, setPausing] = useState(false)
  const statistics = useRef<HTMLDetailsElement>(null)
  const stream = useRef<WebSocket>(null)
  const [speed, setSpeed] = useState(saved.speed ?? 1)
  const stepDuration = 320 / speed
  const streamDuration = useRef(stepDuration)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const active = useRef(false)
  const current = useRef(saved.run?.id)
  const pending = useRef(false)

  useEffect(() => {
    active.current = true
    let disposed = false
    void Promise.allSettled([
      saved.map
        ? undefined
        : trainingRequest<PreparedMap>('/maps/generate', {
            method: 'POST',
            body: {},
          }),
      trainingRequest<MapOption[]>('/maps'),
    ]).then(([generated, saved]) => {
      if (disposed) return
      if (generated.status === 'fulfilled') {
        if (generated.value) setMap(generated.value)
      } else {
        setError(describe(generated.reason))
      }
      if (saved.status === 'fulfilled') setMaps(saved.value)
    })
    return () => {
      disposed = true
      active.current = false
      if (!storageKey && current.current) {
        void deleteRun(current.current).catch(() => undefined)
        current.current = undefined
      }
    }
  }, [saved.map, storageKey])

  const reviewed = reviewTick === undefined ? undefined : frames.get(reviewTick)
  useEffect(() => {
    if (!storageKey || !map) return
    const snapshot: SavedTraining = {
      map,
      config,
      bots,
      mapId,
      name,
      speed,
      run,
      reviewed,
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(snapshot))
    } catch {
      // При недоступном хранилище состояние остаётся в открытой вкладке.
    }
  }, [storageKey, map, config, bots, mapId, name, speed, run, reviewed])

  const perform = useCallback(async (operation: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await operation()
    } catch (failure) {
      if (active.current) setError(describe(failure))
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }, [])

  const receiveFrame = useCallback((frame: Run) => {
    setRun(frame)
    const sample = frame.sample
    if (sample) {
      setSamples((previous) =>
        sample.tick > (previous.at(-1)?.tick ?? 0)
          ? [...previous, sample]
          : previous,
      )
    }
    setFrames((previous) => new Map(previous).set(frame.arena.tick, frame))
  }, [])

  useEffect(() => {
    if (!saved.run || saved.run.arena.finished) return
    const id = saved.run.id
    const controller = new AbortController()
    void trainingRequest<Run>(`/runs/${encodeURIComponent(id)}`, {
      signal: controller.signal,
    })
      .then((frame) => {
        if (controller.signal.aborted || current.current !== id) return
        receiveFrame(frame)
        setRecovery('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted && current.current === id)
          setRecovery('unavailable')
      })
    return () => controller.abort()
  }, [saved.run, receiveFrame])

  const step = useCallback(
    (snapshot: Run) =>
      perform(async () => {
        const path = `/runs/${snapshot.id}`
        let next: Run
        try {
          next = await trainingRequest<Run>(path + '/step', {
            method: 'POST',
            body: { expected_tick: snapshot.arena.tick },
            acceptConflict: true,
          })
        } catch (failure) {
          if (current.current !== snapshot.id) return
          setPlaying(false)
          const recovered = await trainingRequest<Run>(path).catch(
            () => undefined,
          )
          if (current.current === snapshot.id && recovered)
            receiveFrame(recovered)
          throw failure
        }
        if (current.current === snapshot.id) {
          receiveFrame(next)
          if (next.arena.finished) setPlaying(false)
        }
      }),
    [perform, receiveFrame],
  )

  const runId = run?.id
  useEffect(() => {
    if (!playing || !runId) return
    const path = `/runs/${runId}`
    const url = new URL(`/api/training${path}/play`, window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('duration_ms', String(streamDuration.current))
    const socket = new WebSocket(url)
    stream.current = socket
    let disposed = false
    let completed = false

    socket.onmessage = ({ data }) => {
      if (disposed || current.current !== runId) return
      const message = JSON.parse(data) as
        Run | { type: 'paused' } | { type: 'error'; message: string }
      if ('arena' in message) {
        receiveFrame(message)
        completed = message.arena.finished
        if (!completed) return
      } else {
        completed = true
        if (message.type === 'paused') setStepMode(true)
        if (message.type === 'error') setError(message.message)
      }
      setPlaying(false)
      setPausing(false)
    }

    socket.onclose = () => {
      if (disposed || completed || current.current !== runId) return
      setPlaying(false)
      setPausing(false)
      // Сверяемся с сервером перед следующим ручным шагом.
      void perform(async () => {
        const recovered = await trainingRequest<Run>(path)
        if (current.current === runId) {
          receiveFrame(recovered)
          setError('Связь с тренировкой прервалась.')
        }
      })
    }

    return () => {
      disposed = true
      stream.current = null
      socket.close()
    }
  }, [playing, runId, perform, receiveFrame])

  function controlStream(
    command: { type: 'pause' } | { type: 'speed'; duration_ms: number },
  ) {
    const socket = stream.current
    if (!socket) return
    const send = () => socket.send(JSON.stringify(command))
    if (socket.readyState === WebSocket.OPEN) send()
    if (socket.readyState === WebSocket.CONNECTING) {
      socket.addEventListener('open', send, { once: true })
    }
  }

  function pause() {
    setPausing(true)
    controlStream({ type: 'pause' })
  }

  function changeSpeed(next: number) {
    setSpeed(next)
    streamDuration.current = 320 / next
    controlStream({ type: 'speed', duration_ms: streamDuration.current })
  }

  const changed =
    !!map && settings.some(({ key }) => map.draft.config[key] !== config[key])
  const maxStarts = snakeLimit(config.width, config.height)
  const valid =
    config.snake_count <= maxStarts &&
    settings.every(
      ({ key, min, max }) =>
        Number.isInteger(config[key]) &&
        config[key] >= min &&
        config[key] <= max,
    )
  const selectedBots = bots.slice(0, config.snake_count - 1)

  function prepare(kind: 'generate' | 'clear') {
    void perform(async () => {
      const result = await trainingRequest<PreparedMap>(`/maps/${kind}`, {
        method: 'POST',
        body:
          kind === 'clear' && map
            ? {
                config,
                seed: map.draft.seed,
                random_starts: map.draft.random_starts || changed,
              }
            : { config },
      })
      if (!active.current) return
      setMap(result)
      setNotice(kind === 'clear' ? 'Карта очищена.' : 'Карта готова.')
    })
  }

  function save() {
    if (!map || !name.trim()) return
    void perform(async () => {
      const result = await trainingRequest<PreparedMap>('/maps', {
        method: 'POST',
        body: { name, draft: map.draft, bots: selectedBots },
      })
      if (
        !active.current ||
        result.id === undefined ||
        result.name === undefined
      )
        return
      setMap(result)
      setMapId(String(result.id))
      setMaps((all) => [{ id: result.id!, name: result.name! }, ...all])
      setNotice('Карта сохранена.')
    })
  }

  function load() {
    if (!mapId) return
    void perform(async () => {
      const result = await trainingRequest<PreparedMap>(`/maps/${mapId}`)
      if (!active.current) return
      setMap(result)
      setConfig(result.draft.config)
      setName(result.name ?? '')
      setBots(initialBots.map((bot, index) => result.bots?.[index] ?? bot))
      setNotice('Карта загружена.')
    })
  }

  const hasAlgorithm =
    blocks !== undefined || modelId !== undefined || !!source?.trim()

  function start() {
    if (!map || !hasAlgorithm) return
    setPlaying(false)
    setPausing(false)
    void perform(async () => {
      const next = await trainingRequest<Run>('/runs', {
        method: 'POST',
        body: {
          ...(blocks
            ? { blocks }
            : modelId === undefined
              ? { source }
              : { model_id: modelId }),
          ...(map.id === undefined ? { draft: map.draft } : { map_id: map.id }),
          bots: selectedBots,
          replace_run: current.current,
        },
      })
      if (!active.current) {
        void deleteRun(next.id).catch(() => undefined)
        return
      }
      current.current = next.id
      setRun(next)
      setRecovery('ready')
      setSamples([])
      setFrames(new Map([[next.arena.tick, next]]))
      setReviewTick(undefined)
      setStepMode(false)
      setPlaying(true)
    })
  }

  function resizePanels(divider: HTMLElement, height: number) {
    const training = divider.previousElementSibling
    const boardArea = training?.querySelector('.match-arena')
    const controlsHeight =
      training && boardArea
        ? training.scrollHeight - boardArea.getBoundingClientRect().height
        : 0
    const minimum = Math.max(220, Math.ceil(controlsHeight) + 48)
    const next = Math.max(minimum, Math.min(1200, Math.round(height)))
    const workspace = divider.parentElement
    workspace?.style.setProperty('--training-upper-height', `${next}px`)
    if (workspace) workspace.dataset.trainingHeightAdjusted = ''
    setTopHeight(next)
  }

  function stop() {
    const id = current.current
    setPlaying(false)
    setPausing(false)
    if (!id) return
    current.current = undefined
    if (!run?.arena.finished) {
      if (compact) setDetailsTab('statistics')
      requestAnimationFrame(() => {
        if (compact) {
          document.getElementById(`${tabId}-statistics-tab`)?.focus()
          return
        }
        const report = statistics.current
        if (!report) return
        report.open = true
        report.querySelector('summary')?.focus({ preventScroll: true })
        report.scrollIntoView({ block: 'nearest' })
      })
    }
    setRun(undefined)
    setRecovery('ready')
    setFrames(new Map())
    setReviewTick(undefined)
    setStepMode(false)
    void deleteRun(id).catch((failure) => {
      if (active.current) setError(describe(failure))
    })
  }

  const viewedRun = reviewed ?? run
  const arena = viewedRun?.arena ?? map?.arena
  const previousTick = (arena?.tick ?? 0) - 1
  const nextTick = (arena?.tick ?? 0) + 1
  const canStepForward =
    reviewTick === undefined
      ? recovery === 'ready' && !!run && !run.arena.finished
      : frames.has(nextTick)

  function stepForward() {
    if (!run) return
    if (reviewTick === undefined) {
      void step(run)
    } else {
      setReviewTick(nextTick === run.arena.tick ? undefined : nextTick)
    }
  }

  function resume() {
    setReviewTick(undefined)
    setStepMode(false)
    if (!run?.arena.finished) {
      setError('')
      setPlaying(true)
    }
  }

  const trainingColors = snakeColor
    ? Object.fromEntries(
        [
          snakeColor,
          ...arenaColors.filter((color) => color !== snakeColor),
        ].map((color, index) => [index + 1, color]),
      )
    : undefined
  const trainingSkins = snakeSkin === undefined ? undefined : { 1: snakeSkin }
  const status =
    !map && !error
      ? 'Готовим карту…'
      : reviewTick !== undefined
        ? 'Просмотр записи'
        : run?.arena.finished
          ? 'Матч завершён'
          : playing
            ? pausing
              ? 'Ставится на паузу…'
              : 'Идёт тестовый матч'
            : run
              ? busy
                ? 'Завершается такт…'
                : 'Пауза'
              : undefined

  function renderSetting(
    { key, label, min, max, marker }: (typeof settings)[number],
    hideLabel = false,
  ) {
    return (
      <NumberField
        key={key}
        hideLabel={hideLabel}
        label={compact && key === 'normal' ? 'Еда' : label}
        icon={
          compact &&
          marker && (
            <MapMarker
              kind={marker}
              color={
                marker === 'head' ? (snakeColor ?? arenaColors[0]) : undefined
              }
            />
          )
        }
        min={min}
        max={
          key === 'snake_count' && Number.isFinite(maxStarts)
            ? Math.max(min, maxStarts)
            : max
        }
        value={Number.isFinite(config[key]) ? config[key] : ''}
        onValueChange={(value) =>
          setConfig((current) => {
            const next = {
              ...current,
              [key]: value === '' ? NaN : value,
            }
            const limit = snakeLimit(next.width, next.height)
            if ((key === 'width' || key === 'height') && limit >= 2) {
              next.snake_count = Math.min(next.snake_count, limit)
            }
            return next
          })
        }
      />
    )
  }

  const opponents = selectedBots.map((bot, index) => (
    <label key={index}>
      {compact ? (
        <span className="training-player-label">
          <MapMarker
            kind="head"
            color={trainingColors?.[index + 2] ?? arenaColors[index + 1]}
          />
          <span aria-hidden="true">{String(index + 2).padStart(2, '0')}</span>
        </span>
      ) : (
        <>Соперник{selectedBots.length > 1 ? ` ${index + 1}` : ''}</>
      )}
      <select
        aria-label={compact ? `Соперник ${index + 1}` : undefined}
        value={bot}
        onChange={(event) =>
          setBots((previous) =>
            previous.map((item, slot) =>
              slot === index ? (event.target.value as Bot) : item,
            ),
          )
        }
      >
        {(Object.keys(botNames) as Bot[]).map((kind) => (
          <option key={kind} value={kind}>
            {botNames[kind]}
          </option>
        ))}
      </select>
    </label>
  ))
  const mapObjects = map?.arena
  const objectCount = mapObjects
    ? mapObjects.obstacles.length +
      mapObjects.water.length +
      mapObjects.food.length +
      mapObjects.poison.length +
      mapObjects.powerups.length
    : undefined
  const [widthSetting, heightSetting, tickSetting] = settings
  const snakeSetting = settings.find(({ key }) => key === 'snake_count')!

  const detailContents = {
    settings: compact ? (
      <fieldset disabled={busy} className="training-configuration">
        <legend className="sr-only">Карта и соперники</legend>
        <section aria-label="Параметры карты">
          <h4>Параметры карты</h4>
          <div className="training-map-dimensions">
            <div
              className="training-map-size"
              role="group"
              aria-label="Размер поля"
            >
              <span>Размер поля</span>
              <div>
                {renderSetting(widthSetting, true)}
                <span aria-hidden="true">×</span>
                {renderSetting(heightSetting, true)}
              </div>
            </div>
            {renderSetting(tickSetting)}
          </div>
        </section>
        <section aria-label="Объекты">
          <div className="training-configuration-heading">
            <h4>Объекты</h4>
            {objectCount !== undefined && (
              <span className="match-muted">{objectCount} на карте</span>
            )}
          </div>
          <div className="training-object-settings">
            {settings
              .filter(({ marker, key }) => marker && key !== 'snake_count')
              .map((field) => renderSetting(field))}
          </div>
        </section>
        <section aria-label="Участники">
          <div className="training-configuration-heading">
            <h4>Участники</h4>
            {renderSetting(snakeSetting, true)}
          </div>
          <div className="training-settings training-opponents">
            <div className="training-player">
              <span className="training-player-label">
                <MapMarker kind="head" color={snakeColor ?? arenaColors[0]} />
                01
              </span>
              <span className="training-player-current">
                Ваш алгоритм
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                >
                  <rect x="4" y="7" width="8" height="6" rx="1" />
                  <path d="M6 7V5a2 2 0 0 1 4 0v2m-2 2v2" />
                </svg>
              </span>
            </div>
            {opponents}
          </div>
        </section>
        <div className="training-configuration-actions match-actions">
          <TestControl
            icon="erase"
            label="Очистить карту"
            disabled={!valid}
            onClick={() => prepare('clear')}
          />
          <button
            type="button"
            className="match-button is-primary"
            disabled={!valid}
            onClick={() => prepare('generate')}
          >
            Сгенерировать карту
          </button>
        </div>
      </fieldset>
    ) : (
      <fieldset disabled={busy}>
        <legend className="sr-only">Карта и соперники</legend>
        <h4>Параметры карты</h4>
        <div className="training-settings">
          {settings.map((field) => renderSetting(field))}
        </div>
        <p className="match-muted">Укажите 0, чтобы отключить объект.</p>
        <h4>Соперники</h4>
        <div className="training-settings training-opponents">{opponents}</div>
        <div className="match-actions">
          <button
            className="match-button"
            disabled={!valid}
            onClick={() => prepare('generate')}
          >
            {map && !changed ? 'Перегенерировать карту' : 'Сгенерировать карту'}
          </button>
          <button
            className="match-button"
            disabled={!valid}
            onClick={() => prepare('clear')}
          >
            Очистить карту
          </button>
        </div>
      </fieldset>
    ),
    maps: (
      <fieldset disabled={busy}>
        <legend className="sr-only">Сохранение и загрузка карты</legend>
        <div className="training-map-actions">
          <div className="training-map-action">
            <h4>Сохранить карту</h4>
            <label>
              Название карты
              <input
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <TestControl
              icon="save"
              primary={compact}
              label="Сохранить карту"
              disabled={!map || changed || !name.trim()}
              onClick={save}
            />
          </div>
          <div className="training-map-action">
            <h4>Загрузить карту</h4>
            <label>
              Сохранённые карты
              <select
                value={mapId}
                onChange={(event) => setMapId(event.target.value)}
              >
                <option value="">Выберите карту</option>
                {maps.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <TestControl
              icon="load"
              label="Загрузить карту"
              disabled={!mapId}
              onClick={load}
            />
          </div>
        </div>
      </fieldset>
    ),
    statistics: (
      <AlgorithmStatistics
        key={run?.id ?? 'last'}
        heading="Последний тест"
        samples={samples}
        onViewTick={
          run && !playing && !pausing
            ? (tick) => {
                if (frames.has(tick))
                  setReviewTick(tick === run.arena.tick ? undefined : tick)
              }
            : undefined
        }
      />
    ),
  }

  const details = (
    <>
      {!run && (
        <>
          {!compact && (
            <details className="training-settings-panel">
              <summary>Карта и соперники</summary>
              {detailContents.settings}
            </details>
          )}
          <details className="training-settings-panel">
            <summary>Сохранённые карты</summary>
            {detailContents.maps}
          </details>
        </>
      )}
      <details
        ref={statistics}
        className="training-settings-panel"
        open={compact && run ? true : undefined}
      >
        <summary>Статистика последней тренировки</summary>
        {detailContents.statistics}
      </details>
    </>
  )

  return (
    <>
      <section
        id={compact ? 'algorithm-training-panel' : undefined}
        hidden={hidden}
        className="algorithm-training"
        aria-labelledby="training-title"
      >
        {compact ? (
          <>
            <h3 id="training-title" className="sr-only">
              Тестовый матч
            </h3>
            {status && (
              <p className="match-muted" role="status">
                {status}
              </p>
            )}
          </>
        ) : (
          <div className="training-heading">
            <h3 id="training-title">Тестовый матч</h3>
            {status && <span role="status">{status}</span>}
          </div>
        )}
        {recovery === 'checking' && (
          <p className="match-muted" role="status">
            Восстанавливаем тестовый матч…
          </p>
        )}
        {recovery === 'unavailable' && (
          <p className="match-muted" role="status">
            Показан последний сохранённый такт. Чтобы снова запустить тест,
            перезапустите его на этой карте.
          </p>
        )}
        {viewedRun?.error && (
          <p className="match-error" role="alert">
            Решение на такте {viewedRun.error.tick}
            {viewedRun.error.line
              ? ` · строка ${viewedRun.error.line}`
              : ''} · {viewedRun.error.message}
          </p>
        )}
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
        {!run && changed && (
          <p
            id="training-map-warning"
            className="training-map-warning"
            role="status"
          >
            <strong>Настройки карты ещё не применены.</strong>
            Сгенерируйте или очистите карту в разделе «Карта и соперники», чтобы
            запустить тест.
          </p>
        )}
        <div className="match-actions training-toolbar">
          {run ? (
            <>
              {playing ? (
                <TestControl
                  icon="pause"
                  label="Пауза"
                  disabled={pausing}
                  onClick={pause}
                />
              ) : (
                <>
                  {(stepMode || run.arena.finished) && (
                    <div
                      className="match-actions"
                      role="group"
                      aria-label="Шаги тестового матча"
                    >
                      <TestControl
                        icon="previous"
                        label="Предыдущий такт"
                        disabled={busy || !frames.has(previousTick)}
                        onClick={() => setReviewTick(previousTick)}
                      />
                      <TestControl
                        icon="next"
                        label="Следующий такт"
                        disabled={busy || !canStepForward}
                        onClick={stepForward}
                      />
                    </div>
                  )}
                  {(!run.arena.finished || reviewTick !== undefined) && (
                    <TestControl
                      icon="play"
                      primary
                      label={
                        run.arena.finished
                          ? 'К итогу'
                          : reviewTick !== undefined
                            ? 'Продолжить с последнего такта'
                            : 'Продолжить'
                      }
                      disabled={
                        busy || (!run.arena.finished && recovery !== 'ready')
                      }
                      onClick={resume}
                    />
                  )}
                </>
              )}
              <TestControl
                icon="restart"
                label="Перезапустить на этой карте"
                disabled={busy || recovery === 'checking' || !hasAlgorithm}
                onClick={start}
              />
              <TestControl
                icon="stop"
                label={run.arena.finished ? 'К настройкам' : 'Завершить тест'}
                onClick={stop}
              />
            </>
          ) : (
            <TestControl
              icon="play"
              primary
              label={busy ? 'Подождите…' : 'Запустить тест'}
              disabled={!map || busy || changed || !hasAlgorithm}
              aria-describedby={changed ? 'training-map-warning' : undefined}
              onClick={start}
            />
          )}
          <label className="arena-speed">
            <span>Скорость</span>
            <select
              aria-label="Скорость"
              value={speed}
              onChange={(event) => changeSpeed(Number(event.target.value))}
            >
              {[0.5, 1, 2, 4].map((item) => (
                <option value={item} key={item}>
                  {item}×
                </option>
              ))}
            </select>
          </label>
        </div>
        {run && (
          <AlgorithmWarning sample={run.sample} duration={stepDuration} />
        )}
        {arena && (
          <ArenaBoard
            key={run?.id ?? 'preview'}
            arena={arena}
            motionDuration={run ? stepDuration : 0}
            snakeColors={trainingColors}
            snakeSkins={trainingSkins}
          />
        )}
        {viewedRun && (
          <ArenaResults
            arena={viewedRun.arena}
            snakeColors={trainingColors}
            training
          />
        )}
        {!compact && details}
      </section>
      {compact && (
        <>
          <div
            className="training-horizontal-divider"
            hidden={hidden}
            role="separator"
            aria-label="Высота редактора и тестовой карты"
            aria-orientation="horizontal"
            aria-valuemin={220}
            aria-valuemax={1200}
            aria-valuenow={topHeight}
            tabIndex={0}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return
              const divider = event.currentTarget
              const height =
                divider.previousElementSibling?.getBoundingClientRect().height
              if (!height) return
              resizeStart.current = { y: event.clientY, height }
              divider.focus({ preventScroll: true })
              divider.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              const start = resizeStart.current
              if (
                start &&
                event.currentTarget.hasPointerCapture(event.pointerId)
              )
                resizePanels(
                  event.currentTarget,
                  start.height + event.clientY - start.y,
                )
            }}
            onLostPointerCapture={() => {
              resizeStart.current = null
            }}
            onKeyDown={(event) => {
              const height =
                event.currentTarget.previousElementSibling?.getBoundingClientRect()
                  .height ?? 400
              const positions = {
                ArrowUp: height - 24,
                ArrowDown: height + 24,
                Home: 220,
                End: 1200,
              }
              const next = positions[event.key as keyof typeof positions]
              if (typeof next !== 'number') return
              event.preventDefault()
              resizePanels(event.currentTarget, next)
            }}
          />
          <section
            ref={detailsPanel}
            className="training-details training-detail-panel"
            aria-label="Настройки и статистика теста"
            hidden={hidden}
          >
            <div
              className="training-detail-tabs"
              role="tablist"
              aria-label="Разделы тестового матча"
            >
              {trainingTabs.map(({ id, label }, index) => {
                const selected = id === (run ? 'statistics' : detailsTab)
                return (
                  <button
                    key={id}
                    type="button"
                    id={`${tabId}-${id}-tab`}
                    role="tab"
                    aria-selected={selected}
                    aria-controls={`${tabId}-${id}-panel`}
                    tabIndex={selected ? 0 : -1}
                    disabled={!!run && id !== 'statistics'}
                    onClick={() => selectDetailsTab(id)}
                    onKeyDown={(event) => {
                      if (run) return
                      const positions = {
                        ArrowLeft: (index + 2) % 3,
                        ArrowRight: (index + 1) % 3,
                        Home: 0,
                        End: 2,
                      }
                      const position =
                        positions[event.key as keyof typeof positions]
                      if (typeof position !== 'number') return
                      event.preventDefault()
                      const next = trainingTabs[position].id
                      selectDetailsTab(next)
                      document
                        .getElementById(`${tabId}-${next}-tab`)
                        ?.focus({ preventScroll: true })
                    }}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
            {trainingTabs.map(({ id }) => (
              <div
                key={id}
                id={`${tabId}-${id}-panel`}
                role="tabpanel"
                aria-labelledby={`${tabId}-${id}-tab`}
                hidden={id !== (run ? 'statistics' : detailsTab)}
                tabIndex={0}
              >
                {detailContents[id]}
              </div>
            ))}
          </section>
        </>
      )}
    </>
  )
}
