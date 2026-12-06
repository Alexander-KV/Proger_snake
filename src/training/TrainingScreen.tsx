import { useCallback, useEffect, useRef, useState } from 'react'
import {
  boardDimensions,
  mapObjects,
  maxObjectCount,
  tickLimits,
} from '../arena/mapSettings'
import { ArenaBoard, ArenaResults } from './ArenaBoard'
import MapEditor from './MapEditor'
import useMapEditor from './useMapEditor'
import {
  botNames,
  defaultConfig,
  trainingRequest,
  type Bot,
  type Config,
  type PreparedMap,
  type Run,
} from './api'

const settings: {
  key: keyof Config
  label: string
  min: number
  max: number
}[] = [
  { key: 'width', label: 'Ширина', ...boardDimensions },
  { key: 'height', label: 'Высота', ...boardDimensions },
  { key: 'snake_count', label: 'Змейки', min: 2, max: 4 },
  { key: 'tick_limit', label: 'Лимит тактов', ...tickLimits },
  ...mapObjects.map(({ key, label }) => ({
    key,
    label,
    min: 0,
    max: maxObjectCount,
  })),
]

const initialBots: Bot[] = ['hunter', 'pathfinding', 'survival']

type TrainingRun = Run & { stepDuration?: number }

function deleteRun(id: string) {
  return trainingRequest<void>(`/runs/${id}`, { method: 'DELETE' })
}

function describe(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Не удалось выполнить действие.'
}

export default function TrainingScreen({ source }: { source: string }) {
  const editor = useMapEditor(true)
  const { map } = editor
  const [config, setConfig] = useState(defaultConfig)
  const [bots, setBots] = useState(initialBots)
  const [run, setRun] = useState<TrainingRun>()
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const current = useRef<string>(undefined)
  const pending = useRef(false)

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (current.current) {
        void deleteRun(current.current).catch(() => undefined)
        current.current = undefined
      }
    }
  }, [])

  const perform = useCallback(async (operation: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (failure) {
      if (active.current) setError(describe(failure))
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }, [])

  const step = useCallback(
    (snapshot: TrainingRun) =>
      perform(async () => {
        const path = `/runs/${snapshot.id}`
        const requestedAt = performance.now()
        let next: Run
        try {
          next = await trainingRequest<Run>(path + '/step', {
            method: 'POST',
            body: { expected_tick: snapshot.arena.tick },
            acceptConflict: true,
          })
        } catch (failure) {
          setPlaying(false)
          const recovered = await trainingRequest<Run>(path).catch(
            () => undefined,
          )
          if (current.current === snapshot.id && recovered) {
            setRun({ ...recovered, stepDuration: snapshot.stepDuration })
          }
          throw failure
        }
        if (current.current === snapshot.id) {
          setRun({ ...next, stepDuration: performance.now() - requestedAt })
          if (next.arena.finished) setPlaying(false)
        }
      }),
    [perform],
  )

  const stepDelay = 320 / speed

  useEffect(() => {
    if (!playing || !run || run.arena.finished || busy) return
    const timer = window.setTimeout(() => void step(run), stepDelay)
    return () => window.clearTimeout(timer)
  }, [playing, run, busy, stepDelay, step])

  const changed =
    !!map && settings.some(({ key }) => map.draft.config[key] !== config[key])
  const valid = settings.every(
    ({ key, min, max }) =>
      Number.isInteger(config[key]) && config[key] >= min && config[key] <= max,
  )
  const selectedBots = bots.slice(0, config.snake_count - 1)

  function loadSettings(saved: PreparedMap) {
    setConfig(saved.draft.config)
    setBots([...(saved.bots ?? []), ...initialBots].slice(0, 3))
  }

  function start() {
    if (!map || editor.busy || changed) return
    setPlaying(false)
    void perform(async () => {
      const next = await trainingRequest<Run>('/runs', {
        method: 'POST',
        body: {
          source,
          ...(map.id === null ? { draft: map.draft } : { map_id: map.id }),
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
      setPlaying(true)
    })
  }

  function stop() {
    const id = current.current
    setPlaying(false)
    if (!id) return
    void perform(async () => {
      await deleteRun(id)
      current.current = undefined
      setRun(undefined)
    })
  }

  const status = run?.arena.finished
    ? 'Матч завершён'
    : playing
      ? 'Идёт тестовый матч'
      : run
        ? busy
          ? 'Завершается такт…'
          : 'Пауза'
        : 'Подготовка поля'

  return (
    <section className="algorithm-training" aria-labelledby="training-title">
      <div className="training-heading">
        <h3 id="training-title">Тестовый матч</h3>
        <span role="status">{status}</span>
      </div>
      <div className="match-actions">
        {run ? (
          <>
            {!run.arena.finished && (
              <>
                {playing ? (
                  <button
                    className="match-button"
                    onClick={() => setPlaying(false)}
                  >
                    Пауза
                  </button>
                ) : (
                  <button
                    className="match-button is-primary"
                    disabled={busy}
                    onClick={() => {
                      setError('')
                      setPlaying(true)
                    }}
                  >
                    Продолжить
                  </button>
                )}
                <button
                  className="match-button"
                  disabled={busy || playing}
                  onClick={() => void step(run)}
                >
                  Один такт
                </button>
              </>
            )}
            <button className="match-button" disabled={busy} onClick={start}>
              Перезапустить на этой карте
            </button>
            <button className="match-link" disabled={busy} onClick={stop}>
              {run.arena.finished ? 'К настройкам' : 'Завершить тест'}
            </button>
          </>
        ) : (
          <button
            className="match-button is-primary"
            disabled={!map || busy || editor.busy || changed || !source.trim()}
            onClick={start}
          >
            Запустить тест
          </button>
        )}
        <label className="arena-speed">
          Скорость
          <select
            value={speed}
            onChange={(event) => setSpeed(Number(event.target.value))}
          >
            {[0.5, 1, 2, 4].map((item) => (
              <option value={item} key={item}>
                {item}×
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className="match-error" role="alert">
          {error}
        </p>
      )}
      {run ? (
        <ArenaBoard
          key={run.id}
          arena={run.arena}
          tickInterval={stepDelay + (run.stepDuration ?? 0)}
        />
      ) : (
        <MapEditor
          editor={editor}
          config={config}
          configValid={valid}
          changed={changed}
          bots={selectedBots}
          disabled={busy}
          onLoad={loadSettings}
        />
      )}
      {run && <ArenaResults arena={run.arena} />}
      {run?.error && (
        <p className="match-error" role="alert">
          Решение на такте {run.error.tick}
          {run.error.line ? ` · строка ${run.error.line}` : ''} ·{' '}
          {run.error.message}
        </p>
      )}
      {!run && (
        <details open className="algorithm-help">
          <summary>Карта и соперники</summary>
          <fieldset disabled={busy || editor.busy}>
            <legend className="sr-only">Настройки карты</legend>
            <div className="training-settings">
              {settings.map(({ key, label, min, max }) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    step={1}
                    value={Number.isNaN(config[key]) ? '' : config[key]}
                    onChange={(event) =>
                      setConfig({
                        ...config,
                        [key]: event.target.valueAsNumber,
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <p className="match-muted">
              Количество объектов применяется при случайной генерации.
            </p>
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
    </section>
  )
}
