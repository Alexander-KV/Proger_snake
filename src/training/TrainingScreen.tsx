import type { BlockProgram } from '../blocks/program'
import AlgorithmStatistics, {
  type AlgorithmSample,
} from './AlgorithmStatistics'
import NumberField from '../components/NumberField'
import { useToast } from '../components/useToast'
import { useCallback, useEffect, useRef, useState } from 'react'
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

const settings: {
  key: keyof Config
  label: string
  min: number
  max: number
}[] = [
  { key: 'width', label: 'Ширина', min: 8, max: 32 },
  { key: 'height', label: 'Высота', min: 8, max: 32 },
  { key: 'snake_count', label: 'Змейки', min: 2, max: maxSnakes },
  { key: 'tick_limit', label: 'Лимит тактов', min: 1, max: 1000 },
  { key: 'obstacles', label: 'Препятствия', min: 0, max: 1024 },
  { key: 'water', label: 'Вода', min: 0, max: 1024 },
  { key: 'normal', label: 'Обычная еда', min: 0, max: 1024 },
  { key: 'gold', label: 'Золотая еда', min: 0, max: 1024 },
  { key: 'poison', label: 'Яд', min: 0, max: 1024 },
  { key: 'shields', label: 'Щиты', min: 0, max: 1024 },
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

import AlgorithmWarning from './AlgorithmWarning'
export default function TrainingScreen({
  source,
  modelId,
  blocks,
  teamId,
  snakeColor,
  snakeSkin,
}: {
  source?: string
  modelId?: number
  blocks?: BlockProgram
  teamId: number | string
  snakeColor: string | undefined
  snakeSkin: number | undefined
}) {
  const [map, setMap] = useState<PreparedMap>()
  const [config, setConfig] = useState(defaultConfig)
  const [bots, setBots] = useState(initialBots)
  const [maps, setMaps] = useState<MapOption[]>([])
  const [mapId, setMapId] = useState('')
  const [name, setName] = useState('')
  const [run, setRun] = useState<Run>()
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
  const [frames, setFrames] = useState<Map<number, Run>>(() => new Map())
  const [reviewTick, setReviewTick] = useState<number>()
  const [stepMode, setStepMode] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [pausing, setPausing] = useState(false)
  const statistics = useRef<HTMLDetailsElement>(null)
  const stream = useRef<WebSocket>(null)
  const [speed, setSpeed] = useState(1)
  const stepDuration = 320 / speed
  const streamDuration = useRef(stepDuration)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const notify = useToast()
  const active = useRef(false)
  const current = useRef<string>(undefined)
  const pending = useRef(false)

  useEffect(() => {
    active.current = true
    let disposed = false
    void Promise.allSettled([
      trainingRequest<PreparedMap>('/maps/generate', {
        method: 'POST',
        body: {},
      }),
      trainingRequest<MapOption[]>('/maps'),
    ]).then(([generated, saved]) => {
      if (disposed) return
      if (generated.status === 'fulfilled') {
        setMap(generated.value)
      } else {
        setError(describe(generated.reason))
      }
      if (saved.status === 'fulfilled') setMaps(saved.value)
    })
    return () => {
      disposed = true
      active.current = false
      if (current.current) {
        void deleteRun(current.current).catch(() => undefined)
        current.current = undefined
      }
    }
  }, [])

  const perform = useCallback(
    async (operation: () => Promise<void>) => {
      if (pending.current) return
      pending.current = true
      setBusy(true)
      setError('')
      try {
        await operation()
      } catch (failure) {
        if (active.current) notify(describe(failure), 'error')
      } finally {
        pending.current = false
        if (active.current) setBusy(false)
      }
    },
    [notify],
  )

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
        if (message.type === 'error') notify(message.message, 'error')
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
  }, [playing, runId, perform, receiveFrame, notify])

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
      notify(kind === 'clear' ? 'Карта очищена.' : 'Карта готова.', 'success')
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
      notify('Карта сохранена.', 'success')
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
      notify('Карта загружена.', 'success')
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
      setSamples([])
      setFrames(new Map([[next.arena.tick, next]]))
      setReviewTick(undefined)
      setStepMode(false)
      setPlaying(true)
    })
  }

  function stop() {
    const id = current.current
    setPlaying(false)
    setPausing(false)
    if (!id) return
    current.current = undefined
    if (!run?.arena.finished) {
      requestAnimationFrame(() => {
        const report = statistics.current
        if (!report) return
        report.open = true
        report.querySelector('summary')?.focus({ preventScroll: true })
        report.scrollIntoView({ block: 'nearest' })
      })
    }
    setRun(undefined)
    setFrames(new Map())
    setReviewTick(undefined)
    setStepMode(false)
    void deleteRun(id).catch((failure) => {
      if (active.current) notify(describe(failure), 'error')
    })
  }

  const viewedRun =
    reviewTick === undefined ? run : (frames.get(reviewTick) ?? run)
  const arena = viewedRun?.arena ?? map?.arena
  const previousTick = (arena?.tick ?? 0) - 1
  const nextTick = (arena?.tick ?? 0) + 1
  const canStepForward =
    reviewTick === undefined
      ? !!run && !run.arena.finished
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

  return (
    <section className="algorithm-training" aria-labelledby="training-title">
      <div className="training-heading">
        <h3 id="training-title">Тестовый матч</h3>
        {status && <span role="status">{status}</span>}
      </div>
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
              <button
                className="match-button"
                disabled={pausing}
                onClick={pause}
              >
                Пауза
              </button>
            ) : (
              <>
                {(stepMode || run.arena.finished) && (
                  <div
                    className="match-actions"
                    role="group"
                    aria-label="Шаги тестового матча"
                  >
                    <button
                      className="match-button"
                      disabled={busy || !frames.has(previousTick)}
                      onClick={() => setReviewTick(previousTick)}
                    >
                      Назад
                    </button>
                    <button
                      className="match-button"
                      disabled={busy || !canStepForward}
                      onClick={stepForward}
                    >
                      Вперёд
                    </button>
                  </div>
                )}
                {(!run.arena.finished || reviewTick !== undefined) && (
                  <button
                    className="match-button is-primary"
                    disabled={busy}
                    onClick={resume}
                  >
                    {run.arena.finished
                      ? 'К итогу'
                      : reviewTick !== undefined
                        ? 'Продолжить с последнего такта'
                        : 'Продолжить'}
                  </button>
                )}
              </>
            )}
            <button className="match-button" disabled={busy} onClick={start}>
              Перезапустить на этой карте
            </button>
            <button className="match-button" onClick={stop}>
              {run.arena.finished ? 'К настройкам' : 'Завершить тест'}
            </button>
          </>
        ) : (
          <button
            className="match-button is-primary"
            disabled={!map || busy || changed || !hasAlgorithm}
            aria-describedby={changed ? 'training-map-warning' : undefined}
            onClick={start}
          >
            {busy ? 'Подождите…' : 'Запустить тест'}
          </button>
        )}
        <label className="arena-speed">
          Скорость
          <select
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
      {run && <AlgorithmWarning sample={run.sample} duration={stepDuration} />}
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
      {!run && (
        <details className="training-settings-panel">
          <summary>Карта и соперники</summary>
          <fieldset disabled={busy}>
            <legend className="sr-only">Карта и соперники</legend>
            <h4>Параметры карты</h4>
            <div className="training-settings">
              {settings.map(({ key, label, min, max }) => (
                <NumberField
                  key={key}
                  label={label}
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
              ))}
            </div>
            <p className="match-muted">Укажите 0, чтобы отключить объект.</p>
            <div className="match-actions">
              <button
                className="match-button"
                disabled={!valid}
                onClick={() => prepare('generate')}
              >
                {map && !changed
                  ? 'Перегенерировать карту'
                  : 'Сгенерировать карту'}
              </button>
              <button
                className="match-button"
                disabled={!valid}
                onClick={() => prepare('clear')}
              >
                Очистить карту
              </button>
            </div>
            <h4>Соперники</h4>
            <div className="training-settings">
              {selectedBots.map((bot, index) => (
                <label key={index}>
                  Соперник {index + 1}
                  <select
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
              ))}
            </div>
          </fieldset>
        </details>
      )}
      {!run && (
        <details className="training-settings-panel">
          <summary>Сохранённые карты</summary>
          <fieldset disabled={busy}>
            <legend className="sr-only">Сохранение и загрузка карты</legend>
            <div className="training-map-actions">
              <label>
                Название карты
                <input
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <button
                className="match-button"
                disabled={!map || changed || !name.trim()}
                onClick={save}
              >
                Сохранить карту
              </button>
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
              <button className="match-button" disabled={!mapId} onClick={load}>
                Загрузить
              </button>
            </div>
          </fieldset>
        </details>
      )}
      <details ref={statistics} className="training-settings-panel">
        <summary>Статистика последней тренировки</summary>
        <AlgorithmStatistics
          key={run?.id ?? 'last'}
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
      </details>
    </section>
  )
}
