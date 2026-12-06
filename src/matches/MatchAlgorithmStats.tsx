import type { AlgorithmIssue } from '../training/api'
import type { AlgorithmStats } from './socket'

const milliseconds = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 2,
})

export default function MatchAlgorithmStats({
  stats,
  error,
}: {
  stats: AlgorithmStats | null
  error: AlgorithmIssue | null
}) {
  if (!stats && !error) return null
  const slowTick = stats?.last_slow_tick
  const timeoutOnSlowTick = error?.code === 'timeout' && error.tick === slowTick

  return (
    <section
      className="match-algorithm-stats"
      aria-label="Статистика моего алгоритма"
    >
      <h3>Мой алгоритм</h3>
      {stats && slowTick != null && !timeoutOnSlowTick && (
        <p className="match-error" role="status">
          Медленное решение на такте {slowTick}. Лимит исполнения{' '}
          {stats.budget_ms} мс.
        </p>
      )}
      {error && (
        <p className="match-error" role="alert">
          {error.tick !== undefined && `Такт ${error.tick} · `}
          {error.line && `строка ${error.line} · `}
          {error.message}
        </p>
      )}
      {stats && (
        <>
          <dl>
            <dt>Решений</dt>
            <dd>{stats.decisions}</dd>
            <dt>Пропущено решений</dt>
            <dd>{stats.missed}</dd>
            <dt>Таймауты</dt>
            <dd>{stats.timeouts}</dd>
            <dt>Другие ошибки</dt>
            <dd>{stats.errors}</dd>
            <dt>Медленные решения</dt>
            <dd>{stats.slow}</dd>
            {stats.sampled > 0 && (
              <>
                <dt>Последнее время</dt>
                <dd>
                  {stats.last_ms === null
                    ? '—'
                    : `${milliseconds.format(stats.last_ms)} мс`}
                </dd>
                <dt>Среднее время</dt>
                <dd>
                  {stats.avg_ms === null
                    ? '—'
                    : `${milliseconds.format(stats.avg_ms)} мс`}
                </dd>
                <dt>Максимальное время</dt>
                <dd>
                  {stats.max_ms === null
                    ? '—'
                    : `${milliseconds.format(stats.max_ms)} мс`}
                </dd>
              </>
            )}
          </dl>
          <p className="match-muted">
            Замеры для {stats.sampled} из {stats.decisions} решений.
          </p>
        </>
      )}
    </section>
  )
}
