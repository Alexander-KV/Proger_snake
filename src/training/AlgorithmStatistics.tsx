import { useId, useState, type MouseEvent } from 'react'

export type AlgorithmSample = {
  tick: number
  elapsed_ms?: number | null
  error?: string
  pending?: boolean
}

const milliseconds = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 3,
})

const axisTime = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 6,
})

function describeTime(sample?: AlgorithmSample) {
  const time =
    sample?.elapsed_ms == null
      ? null
      : `${milliseconds.format(sample.elapsed_ms)} мс`
  if (sample?.pending) return 'Ответ не успел к концу такта'
  if (sample?.error)
    return time ? `Ошибка алгоритма · ${time}` : 'Ошибка алгоритма'
  return time ?? 'Нет замера'
}

function formatMetric(value: number | undefined) {
  return value === undefined ? '—' : milliseconds.format(value)
}

function graphCeiling(peak: number | undefined) {
  if (!peak || peak <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(peak))
  return (
    ([1, 2, 5, 10].find((scale) => scale * magnitude >= peak) ?? 10) * magnitude
  )
}

export default function AlgorithmStatistics({
  samples,
  onViewTick,
  heading = 'Замеры алгоритма',
}: {
  samples: AlgorithmSample[]
  onViewTick?: (tick: number) => void
  heading?: string
}) {
  const graphId = useId()
  const [selectedTick, setSelectedTick] = useState<number>()
  const [hoveredTick, setHoveredTick] = useState<number>()
  if (!samples.length) return <p>Замеров пока нет.</p>

  const times = samples
    .flatMap(({ elapsed_ms }) => (elapsed_ms == null ? [] : [elapsed_ms]))
    .sort((a, b) => a - b)
  const midpoint = Math.floor(times.length / 2)
  const median = times.length
    ? (times[midpoint] + times[Math.floor((times.length - 1) / 2)]) / 2
    : undefined
  const peak = times.at(-1)
  const slowest = samples.find(
    ({ elapsed_ms }) => peak !== undefined && elapsed_ms === peak,
  )
  const failures = samples.filter(({ error }) => error).length
  const pending = samples.filter((sample) => sample.pending).length
  const lastTick = samples.at(-1)!.tick
  const tick = Math.min(selectedTick ?? slowest?.tick ?? lastTick, lastTick)
  const selected = samples.find((sample) => sample.tick === tick)
  const hovered = samples.find((sample) => sample.tick === hoveredTick)
  const ceiling = graphCeiling(peak)
  const x = (tick: number) =>
    lastTick === 1 ? 50 : ((tick - 1) / (lastTick - 1)) * 100
  const y = (value: number) => 100 - (value / ceiling) * 100
  const path = samples
    .map(({ tick, elapsed_ms }, index) => {
      if (elapsed_ms == null) return ''
      const previous = samples[index - 1]
      const connected =
        previous?.elapsed_ms != null && previous.tick === tick - 1
      return `${connected ? 'L' : 'M'}${x(tick)},${y(elapsed_ms)}`
    })
    .join(' ')
  const axisTicks = [
    ...new Set([
      1,
      1 + Math.round((lastTick - 1) / 3),
      1 + Math.round(((lastTick - 1) * 2) / 3),
      lastTick,
    ]),
  ]

  function selectTick(value: number) {
    const next = Math.max(1, Math.min(lastTick, value))
    setSelectedTick(next)
    onViewTick?.(next)
  }

  function tickAtPointer(event: MouseEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    return Math.max(
      1,
      Math.min(
        lastTick,
        1 + Math.round(((event.clientX - left) / width) * (lastTick - 1)),
      ),
    )
  }

  return (
    <div className="algorithm-statistics">
      <div className="algorithm-statistics-heading">
        <strong>{heading}</strong>
        <span className="match-muted">Тактов: {lastTick}</span>
      </div>
      <dl className="algorithm-statistics-metrics">
        <div>
          <dt>Медиана</dt>
          <dd className="algorithm-statistics-time">
            {formatMetric(median)}
            {median !== undefined && <span>мс</span>}
          </dd>
        </div>
        <div>
          <dt className="algorithm-statistics-maximum">
            Максимум
            {slowest && (
              <a
                href={`#${graphId}`}
                className="match-link"
                aria-label={`Самый медленный такт: ${slowest.tick}, ${formatMetric(peak)} мс`}
                onClick={(event) => {
                  event.preventDefault()
                  selectTick(slowest.tick)
                  document
                    .getElementById(graphId)
                    ?.focus({ preventScroll: true })
                }}
              >
                Такт {slowest.tick}
              </a>
            )}
          </dt>
          <dd className="algorithm-statistics-time">
            {formatMetric(peak)}
            {peak !== undefined && <span>мс</span>}
          </dd>
        </div>
        <div>
          <dt>Ошибки</dt>
          <dd className="algorithm-statistics-count">{failures}</dd>
        </div>
        <div>
          <dt>Без ответа в срок</dt>
          <dd className="algorithm-statistics-count">{pending}</dd>
        </div>
      </dl>
      <div className="algorithm-statistics-chart">
        <strong>Время выполнения</strong>
        {times.length > 0 ? (
          <div className="algorithm-statistics-graph">
            <div className="algorithm-statistics-scale" aria-hidden="true">
              {[ceiling, ceiling / 2, 0].map((value) => (
                <span key={value}>{axisTime.format(value)}</span>
              ))}
            </div>
            <div
              className="algorithm-statistics-plot"
              id={graphId}
              role="slider"
              tabIndex={0}
              aria-label="Такт на графике времени выполнения"
              aria-valuemin={1}
              aria-valuemax={lastTick}
              aria-valuenow={tick}
              aria-valuetext={`Такт ${tick}: ${describeTime(selected)}`}
              onMouseMove={(event) => setHoveredTick(tickAtPointer(event))}
              onMouseLeave={() => setHoveredTick(undefined)}
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true })
                selectTick(tickAtPointer(event))
              }}
              onKeyDown={(event) => {
                const positions = {
                  ArrowLeft: tick - 1,
                  ArrowDown: tick - 1,
                  ArrowRight: tick + 1,
                  ArrowUp: tick + 1,
                  Home: 1,
                  End: lastTick,
                }
                const target = positions[event.key as keyof typeof positions]
                if (typeof target !== 'number') return
                event.preventDefault()
                setHoveredTick(undefined)
                selectTick(target)
              }}
            >
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  className="algorithm-statistics-gridline"
                  d="M0 0H100M0 50H100"
                />
                <path className="algorithm-statistics-axis" d="M0 100H100" />
                <path
                  className="algorithm-statistics-gridline"
                  d={`M${x(tick)} 0V100`}
                />
                {hoveredTick !== undefined && hoveredTick !== tick && (
                  <path
                    className="algorithm-statistics-gridline is-hovered"
                    d={`M${x(hoveredTick)} 0V100`}
                  />
                )}
                <path className="algorithm-statistics-line" d={path} />
                {samples.length > 1 &&
                  samples.map(({ tick, elapsed_ms }, index) =>
                    elapsed_ms != null &&
                    !(
                      samples[index - 1]?.tick === tick - 1 &&
                      samples[index - 1]?.elapsed_ms != null
                    ) &&
                    !(
                      samples[index + 1]?.tick === tick + 1 &&
                      samples[index + 1]?.elapsed_ms != null
                    ) ? (
                      <circle
                        key={tick}
                        cx={x(tick)}
                        cy={y(elapsed_ms)}
                        r="0.5"
                      />
                    ) : null,
                  )}
              </svg>
              {selected?.elapsed_ms != null && (
                <span
                  className="algorithm-statistics-marker"
                  style={{
                    left: `${x(tick)}%`,
                    top: `${y(selected.elapsed_ms)}%`,
                  }}
                  aria-hidden="true"
                />
              )}
              {hoveredTick !== undefined && (
                <span
                  className="algorithm-statistics-tooltip"
                  style={{
                    left: `${Math.max(16, Math.min(84, x(hoveredTick)))}%`,
                  }}
                  aria-hidden="true"
                >
                  Такт {hoveredTick} · {describeTime(hovered)}
                </span>
              )}
            </div>
            <div
              className="algorithm-statistics-axis-labels"
              aria-hidden="true"
            >
              {axisTicks.map((value) => (
                <span key={value} style={{ left: `${x(value)}%` }}>
                  {value}
                </span>
              ))}
            </div>
            <span className="algorithm-statistics-axis-name">Такт</span>
          </div>
        ) : (
          <p>Пока нет замеров времени завершённых вызовов.</p>
        )}
        <div className="algorithm-statistics-navigation">
          <button
            type="button"
            className="algorithm-statistics-arrow"
            aria-label="Предыдущий такт"
            disabled={tick === 1}
            onClick={() => selectTick(tick - 1)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m10 3-5 5 5 5" />
            </svg>
          </button>
          <span>
            Такт {tick} <span className="match-muted">/ {lastTick}</span>
          </span>
          <button
            type="button"
            className="algorithm-statistics-arrow"
            aria-label="Следующий такт"
            disabled={tick === lastTick}
            onClick={() => selectTick(tick + 1)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m6 3 5 5-5 5" />
            </svg>
          </button>
          <output>{describeTime(selected)}</output>
        </div>
      </div>
    </div>
  )
}
