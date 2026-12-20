import { useState } from 'react'

export type AlgorithmSample = {
  tick: number
  elapsed_ms?: number | null
  error?: string
  pending?: boolean
}

const milliseconds = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 3,
})

function formatTime(value: number | null | undefined) {
  return value == null ? '—' : `${milliseconds.format(value)} мс`
}

export default function AlgorithmStatistics({
  samples,
  onViewTick,
}: {
  samples: AlgorithmSample[]
  onViewTick?: (tick: number) => void
}) {
  const [selectedTick, setSelectedTick] = useState<number>()
  if (!samples.length) return <p>Замеров пока нет.</p>

  const measured = samples.flatMap(({ elapsed_ms }) =>
    elapsed_ms == null ? [] : [elapsed_ms],
  )
  const times = measured.sort((a, b) => a - b)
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
  const tick = Math.min(selectedTick ?? lastTick, lastTick)
  const selected = samples.find((sample) => sample.tick === tick)
  const ceiling = peak && peak > 0 ? peak : 1
  const x = (tick: number) => 4 + ((tick - 1) / Math.max(1, lastTick - 1)) * 632
  const y = (value: number) => 122 - (value / ceiling) * 116
  const path = samples
    .map(({ tick, elapsed_ms }, index) => {
      if (elapsed_ms == null) return ''
      const previous = samples[index - 1]
      const connected =
        previous?.elapsed_ms != null && previous.tick === tick - 1
      return `${connected ? 'L' : 'M'}${x(tick)},${y(elapsed_ms)}`
    })
    .join(' ')

  return (
    <div className="algorithm-statistics">
      <dl className="match-setting-summary algorithm-statistics-metrics">
        <div>
          <dt>Медиана</dt>
          <dd>{formatTime(median)}</dd>
        </div>
        <div>
          <dt>Самый медленный такт</dt>
          <dd>
            {slowest ? (
              <button
                className="match-link"
                onClick={() => setSelectedTick(slowest.tick)}
              >
                {formatTime(peak)} · такт {slowest.tick}
              </button>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div>
          <dt>Ошибки алгоритма</dt>
          <dd>{failures}</dd>
        </div>
        <div>
          <dt>Такты без ответа в срок</dt>
          <dd>{pending}</dd>
        </div>
      </dl>
      <div className="algorithm-statistics-chart">
        <strong>Время выполнения по тактам</strong>
        {times.length > 0 ? (
          <>
            <span>{formatTime(peak)}</span>
            <svg
              viewBox="0 0 640 128"
              preserveAspectRatio="none"
              role="img"
              aria-label="График времени выполнения по тактам. Точные значения доступны под графиком."
            >
              <path className="algorithm-statistics-axis" d="M4 122H636" />
              <path
                className="algorithm-statistics-axis"
                d={`M${x(tick)} 6V122`}
              />
              <path className="algorithm-statistics-line" d={path} />
              {samples.map(({ tick, elapsed_ms }) =>
                elapsed_ms == null ? null : (
                  <circle key={tick} cx={x(tick)} cy={y(elapsed_ms)} r="1.8" />
                ),
              )}
            </svg>
            <div className="algorithm-statistics-axis-labels">
              <span>Такт 1</span>
              <span>Такт {lastTick}</span>
            </div>
          </>
        ) : (
          <p>Пока нет замеров времени завершённых вызовов.</p>
        )}
        <label className="algorithm-statistics-tick">
          Такт {tick}
          <input
            type="range"
            min={1}
            max={lastTick}
            value={tick}
            disabled={lastTick === 1}
            onChange={(event) => setSelectedTick(Number(event.target.value))}
          />
        </label>
        <output>
          {selected?.pending
            ? 'Ответ не успел к концу такта'
            : selected?.error
              ? `Ошибка алгоритма${selected.elapsed_ms == null ? '' : ` · ${formatTime(selected.elapsed_ms)}`}`
              : selected?.elapsed_ms == null
                ? 'Нет замера'
                : formatTime(selected.elapsed_ms)}
        </output>
        {onViewTick && (
          <button className="match-link" onClick={() => onViewTick(tick)}>
            Показать такт на карте
          </button>
        )}
      </div>
      <p className="algorithm-statistics-note">
        Время измеряется после запуска Python, без ожидания в очереди. Поздний
        ответ отмечается на такте, в котором был получен.
      </p>
    </div>
  )
}
