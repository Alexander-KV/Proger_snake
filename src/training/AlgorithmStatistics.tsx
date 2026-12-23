import RangeInput from '../components/RangeInput'
import { useId, useState, type MouseEvent, type ReactNode } from 'react'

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
  maximumFractionDigits: 6,
})

function describeTime(sample?: AlgorithmSample) {
  const time =
    sample?.elapsed_ms == null
      ? null
      : `${milliseconds.format(sample.elapsed_ms)} мс`
  if (sample?.pending) return 'Ответ не успел к концу такта'
  if (sample?.error === 'timeout')
    return time ? `Истёк лимит времени · ${time}` : 'Истёк лимит времени'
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
  roundTicks,
  deadlineAt,
  roundPicker,
  renderFrame,
}: {
  samples: AlgorithmSample[]
  onViewTick?: (tick: number) => void
  heading?: string
  roundTicks?: number
  deadlineAt?: (tick: number) => number
  roundPicker?: ReactNode
  renderFrame?: (tick: number) => ReactNode
}) {
  const graphId = useId()
  const match = renderFrame !== undefined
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
  const hasLate = samples.some(
    ({ pending, error }) => pending || error === 'timeout',
  )
  const hasErrors = samples.some(
    ({ pending, error }) => !pending && error && error !== 'timeout',
  )
  const lastTick = Math.max(1, roundTicks ?? 0, samples.at(-1)!.tick)
  const tick = Math.min(selectedTick ?? slowest?.tick ?? lastTick, lastTick)
  const selected = samples.find((sample) => sample.tick === tick)
  const hovered = samples.find((sample) => sample.tick === hoveredTick)
  const longestInterval = deadlineAt?.(1)
  const shortestInterval = deadlineAt?.(lastTick)
  const ceiling = graphCeiling(
    longestInterval !== undefined && (!peak || longestInterval <= peak * 3)
      ? Math.max(peak ?? 0, longestInterval)
      : peak,
  )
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
  const deadlines = deadlineAt
    ? Array.from({ length: lastTick }, (_, index) => {
        const tick = index + 1
        const limit = deadlineAt(tick)
        const previous = tick === 1 ? undefined : deadlineAt(tick - 1)
        const at = Math.max(0, y(limit))
        if (previous === undefined) return `M0,${at}`
        return limit === previous ? '' : `H${x(tick)}V${at}`
      }).join(' ') + ' H100'
    : undefined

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

  const navigation = (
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
        {!match && 'Такт '}
        {tick} <span className="match-muted">/ {lastTick}</span>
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
      {match && (
        <RangeInput
          min={1}
          max={lastTick}
          value={tick}
          aria-label="Выбрать такт"
          aria-valuetext={`Такт ${tick} из ${lastTick}`}
          disabled={lastTick === 1}
          onChange={(event) => selectTick(event.currentTarget.valueAsNumber)}
        />
      )}
      {!match && <output>{describeTime(selected)}</output>}
    </div>
  )
  const peakLink = slowest && (
    <a
      href={`#${graphId}`}
      className="match-link"
      aria-label={`Самый медленный такт: ${slowest.tick}, ${formatMetric(peak)} мс`}
      onClick={(event) => {
        event.preventDefault()
        selectTick(slowest.tick)
        document.getElementById(graphId)?.focus({ preventScroll: true })
      }}
    >
      Такт {slowest.tick}
    </a>
  )

  return (
    <div
      className={
        match
          ? 'algorithm-statistics match-statistics-detail'
          : 'algorithm-statistics'
      }
    >
      <div className="algorithm-statistics-summary">
        <div className="algorithm-statistics-heading">
          {roundPicker ?? <strong>{heading}</strong>}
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
              {!match && peakLink}
            </dt>
            <dd className="algorithm-statistics-time">
              {formatMetric(peak)}
              {peak !== undefined && <span>мс</span>}
            </dd>
            {match && peakLink && (
              <dd className="algorithm-statistics-peak-link">{peakLink}</dd>
            )}
          </div>
          <div>
            <dt>Ошибки</dt>
            <dd
              className="algorithm-statistics-count"
              data-alert={(match && failures > 0) || undefined}
            >
              {failures}
            </dd>
          </div>
          <div>
            <dt>{match ? 'Просрочки' : 'Без ответа в срок'}</dt>
            <dd
              className="algorithm-statistics-count"
              data-alert={(match && pending > 0) || undefined}
            >
              {pending}
            </dd>
          </div>
        </dl>
      </div>
      <div className="algorithm-statistics-chart">
        <div className="algorithm-statistics-chart-heading">
          <strong>Время выполнения</strong>
          {match && <span className="match-muted">мс</span>}
          {longestInterval !== undefined && longestInterval <= ceiling && (
            <span className="algorithm-statistics-deadline-label">
              Интервал такта {milliseconds.format(longestInterval)}
              {shortestInterval !== undefined &&
                shortestInterval !== longestInterval &&
                ` → ${milliseconds.format(shortestInterval)}`}{' '}
              мс
            </span>
          )}
        </div>
        {times.length > 0 || match ? (
          <div className="algorithm-statistics-graph">
            <div className="algorithm-statistics-scale" aria-hidden="true">
              {(match
                ? [ceiling, ceiling * 0.75, ceiling / 2, ceiling * 0.25, 0]
                : [ceiling, ceiling / 2, 0]
              ).map((value) => (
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
                  d={
                    match
                      ? 'M0 0H100M0 25H100M0 50H100M0 75H100'
                      : 'M0 0H100M0 50H100'
                  }
                />
                <path className="algorithm-statistics-axis" d="M0 100H100" />
                <path
                  className="algorithm-statistics-gridline is-selected"
                  d={`M${x(tick)} 0V100`}
                />
                {hoveredTick !== undefined && hoveredTick !== tick && (
                  <path
                    className="algorithm-statistics-gridline is-hovered"
                    d={`M${x(hoveredTick)} 0V100`}
                  />
                )}
                {deadlines &&
                  longestInterval !== undefined &&
                  longestInterval <= ceiling && (
                    <path
                      className="algorithm-statistics-deadline"
                      d={deadlines}
                    />
                  )}
                <path className="algorithm-statistics-line" d={path} />
                {samples.map(({ tick, elapsed_ms }, index) =>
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
              {match &&
                samples.map((sample) => {
                  if (!sample.pending && !sample.error) return null
                  const missed = sample.pending || sample.error === 'timeout'
                  return (
                    <span
                      key={sample.tick}
                      className={`algorithm-statistics-event ${missed ? 'is-late' : 'is-error'}`}
                      style={{
                        left: `${x(sample.tick)}%`,
                        top: `${sample.elapsed_ms == null ? 94 : y(sample.elapsed_ms)}%`,
                      }}
                      aria-hidden="true"
                    />
                  )
                })}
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
              {match && selected?.elapsed_ms == null && (
                <span
                  className="algorithm-statistics-tick-marker"
                  style={{ left: `${x(tick)}%` }}
                  aria-hidden="true"
                />
              )}
              {hoveredTick !== undefined && (
                <span
                  className="algorithm-statistics-tooltip"
                  style={{
                    left: `clamp(min(50%, 6rem), ${x(hoveredTick)}%, max(50%, 100% - 6rem))`,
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
            {match && (hasLate || hasErrors) && (
              <div className="algorithm-statistics-events">
                {hasErrors && (
                  <span>
                    <i className="is-error" aria-hidden="true" /> Ошибка
                  </span>
                )}
                {hasLate && (
                  <span>
                    <i className="is-late" aria-hidden="true" /> Вышло время
                  </span>
                )}
              </div>
            )}
            <span className="algorithm-statistics-axis-name">Такт</span>
          </div>
        ) : (
          <p>Пока нет замеров времени завершённых вызовов.</p>
        )}
        {match ? (
          <TickDetails
            tick={tick}
            sample={selected}
            deadline={deadlineAt?.(tick)}
          />
        ) : (
          navigation
        )}
      </div>
      {renderFrame && (
        <div className="match-statistics-map">
          {renderFrame(tick)}
          {navigation}
        </div>
      )}
    </div>
  )
}

const percentage = new Intl.NumberFormat('ru-RU', {
  style: 'percent',
  maximumFractionDigits: 3,
  minimumFractionDigits: 3,
})

function TickDetails({
  tick,
  sample,
  deadline,
}: {
  tick: number
  sample?: AlgorithmSample
  deadline?: number
}) {
  const elapsed = sample?.elapsed_ms ?? undefined
  return (
    <section
      className="algorithm-tick-details"
      aria-label={`Замер такта ${tick}`}
    >
      <header>
        <strong>Такт {tick}</strong>
        <span>Время выполнения</span>
      </header>
      <p className="algorithm-statistics-time">
        {formatMetric(elapsed)}
        {elapsed !== undefined && <span>мс</span>}
      </p>
      {(elapsed === undefined || sample?.pending || sample?.error) && (
        <p className="match-muted">{describeTime(sample)}</p>
      )}
      <dl>
        <div>
          <dt>Лимит времени</dt>
          <dd>
            {deadline === undefined ? '—' : `${formatMetric(deadline)} мс`}
          </dd>
        </div>
        <div>
          <dt>Использовано</dt>
          <dd>
            {deadline && elapsed !== undefined
              ? percentage.format(elapsed / deadline)
              : '—'}
          </dd>
        </div>
      </dl>
    </section>
  )
}
