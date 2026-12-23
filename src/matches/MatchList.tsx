import { matchTitle } from './title'
import MatchStatus, { MatchRoundProgress } from './MatchStatus'
import type { AccountRole } from '../AuthDialog'
import { useState } from 'react'
import { useToast } from '../components/useToast'
import { MatchError, MatchSocket, type MatchSummary } from './socket'
import useMatchSubscription from './useMatchSubscription'

const pageSize = 5

const historyFilters = [
  ['all', 'Все статусы'],
  ['completed', 'Завершён'],
  ['closed', 'Отменён'],
  ['unplayed', 'Не состоялся'],
] as const

const iconPaths = {
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  teams:
    'M15 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M22 20v-2a4 4 0 0 0-3-4 M16 4a4 4 0 0 1 0 8 M12 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  grid: 'M4 4h16v16H4z M4 9h16 M4 15h16 M9 4v16 M15 4v16',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z',
  arrow: 'M4 12h15m-5-5 5 5-5 5',
  details: 'M6 18 18 6 M8 6h10v10',
  down: 'm6 9 6 6 6-6',
  plus: 'M12 5v14 M5 12h14',
  retry: 'M4 11a8 8 0 1 1 2 6 M4 5v6h6',
}

function ListIcon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg
      className="match-list-icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={iconPaths[name]} />
    </svg>
  )
}

function historyStatus(match: MatchSummary) {
  if (match.status === 'closed') return 'closed'
  return match.played_rounds === 0 ? 'unplayed' : 'completed'
}

function statusColor(match: MatchSummary) {
  if (match.status === 'finished') {
    return historyStatus(match) === 'unplayed' ? 'neutral' : 'green'
  }
  switch (match.status) {
    case 'closed':
      return 'neutral'
    case 'running':
      return 'green'
    case 'preparing':
    case 'preparation_paused':
    case 'countdown':
      return 'blue'
    default:
      return 'amber'
  }
}

function ListStatus({
  match,
  showProgress,
}: {
  match: MatchSummary
  showProgress?: boolean
}) {
  return (
    <span className="match-list-status" data-color={statusColor(match)}>
      <span>
        <MatchStatus
          match={match}
          full={match.participant_count >= match.capacity}
          showProgress={showProgress}
        />
      </span>
    </span>
  )
}

function BoardDimensions({ match }: { match: MatchSummary }) {
  return (
    <>
      {match.board_size} × {match.board_height ?? match.board_size}
    </>
  )
}

export default function MatchList({
  role,
  socket,
  online,
  onOpen,
  onCreate,
  onTraining,
}: {
  role: AccountRole
  socket: MatchSocket
  online: boolean
  onOpen: (id: number) => void
  onCreate: () => void
  onTraining: () => void
}) {
  const { data, error, retry } = useMatchSubscription(socket, { view: 'list' })
  const notify = useToast()
  const [joining, setJoining] = useState<number>()
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [historyFilter, setHistoryFilter] = useState('all')

  async function join(id: number) {
    setJoining(id)
    try {
      const result = await socket.send('join_match', { match_id: id })
      notify('Вы присоединились к матчу.', 'success')
      onOpen(result.id)
    } catch (failure) {
      notify(
        failure instanceof MatchError
          ? failure.message
          : 'Не удалось присоединиться к матчу.',
        'error',
      )
      if (failure instanceof MatchError) {
        if (
          ['match_full', 'active_match', 'match_not_waiting'].includes(
            failure.code,
          )
        )
          retry()
      }
    } finally {
      setJoining(undefined)
    }
  }

  if (error)
    return (
      <>
        <p className="match-error" role="alert">
          {error.message}
        </p>
        <button className="match-button" onClick={retry} disabled={!online}>
          <ListIcon name="retry" /> Повторить
        </button>
      </>
    )
  if (!data || !('matches' in data))
    return (
      <p role="status" data-screen-pending>
        Загружаем матчи…
      </p>
    )

  const currentMatch = data.current_match_id
  const hasCurrentMatch = currentMatch !== null
  const active = data.matches.filter(
    ({ status }) => status !== 'finished' && status !== 'closed',
  )
  const finished = data.matches.filter(
    ({ status }) => status === 'finished' || status === 'closed',
  )
  const filteredHistory = finished.filter(
    (match) =>
      historyFilter === 'all' || historyStatus(match) === historyFilter,
  )
  const visibleHistory = filteredHistory.slice(0, visibleCount)

  return (
    <div className="match-list">
      {hasCurrentMatch && (
        <p className="match-current">
          Ваша команда уже в матче.{' '}
          <button className="match-link" onClick={() => onOpen(currentMatch)}>
            Открыть текущий матч <ListIcon name="arrow" />
          </button>
        </p>
      )}
      <section aria-labelledby="active-matches">
        <div className="match-list-heading">
          <h2 id="active-matches">
            Активные матчи <span>{active.length}</span>
          </h2>
          {role === 'organizer' && (
            <button className="match-button is-primary" onClick={onCreate}>
              <ListIcon name="plus" /> Создать матч
            </button>
          )}
        </div>
        {active.length === 0 ? (
          <div className="match-empty">
            <p>Сейчас нет активных матчей.</p>
            {role === 'participant' && (
              <button className="match-button" onClick={onTraining}>
                Перейти к тренировке <ListIcon name="arrow" />
              </button>
            )}
          </div>
        ) : (
          <ul className="match-list-cards">
            {active.map((match) => {
              const canJoin =
                role === 'participant' &&
                match.status === 'waiting' &&
                match.participant_count < match.capacity &&
                !hasCurrentMatch
              return (
                <li className="match-list-card" key={match.id}>
                  <h3>{matchTitle(match)}</h3>
                  <ListStatus match={match} showProgress={false} />
                  <dl>
                    <div>
                      <dt>Команды</dt>
                      <dd>
                        <ListIcon name="teams" />
                        {match.participant_count} / {match.capacity}
                        {match.capacity <= 8 && (
                          <span className="match-list-seats" aria-hidden="true">
                            {Array.from(
                              { length: match.capacity },
                              (_, index) => (
                                <i
                                  key={index}
                                  data-taken={index < match.participant_count}
                                />
                              ),
                            )}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Размер карты</dt>
                      <dd>
                        <ListIcon name="grid" />
                        <BoardDimensions match={match} />
                      </dd>
                    </div>
                    <div>
                      <dt>Раунды</dt>
                      <dd>
                        <MatchRoundProgress match={match} />
                      </dd>
                    </div>
                  </dl>
                  <div className="match-actions">
                    <button
                      className="match-button"
                      onClick={() => onOpen(match.id)}
                    >
                      <ListIcon
                        name={
                          currentMatch === match.id || role === 'organizer'
                            ? 'arrow'
                            : 'eye'
                        }
                      />
                      {currentMatch === match.id || role === 'organizer'
                        ? 'Открыть матч'
                        : 'Наблюдать'}
                    </button>
                    {canJoin && (
                      <button
                        className="match-button is-primary"
                        disabled={!online || joining !== undefined}
                        onClick={() => void join(match.id)}
                      >
                        {joining === match.id
                          ? 'Подключаемся…'
                          : 'Присоединиться'}
                        <ListIcon name="arrow" />
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      <section
        className="match-list-history"
        aria-labelledby="finished-matches"
      >
        <div className="match-list-heading">
          <h2 id="finished-matches">Прошедшие матчи</h2>
          {finished.length > 0 && (
            <label className="match-list-filter">
              <ListIcon name="filter" />
              <select
                aria-label="Статус прошедших матчей"
                value={historyFilter}
                onChange={(event) => {
                  setHistoryFilter(event.target.value)
                  setVisibleCount(pageSize)
                }}
              >
                {historyFilters.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <ListIcon name="down" />
            </label>
          )}
        </div>
        {visibleHistory.length > 0 ? (
          <>
            <div className="match-table-wrap">
              <table className="match-table" aria-labelledby="finished-matches">
                <thead>
                  <tr>
                    <th scope="col">Матч</th>
                    <th scope="col">Команды</th>
                    <th scope="col">Карта</th>
                    <th scope="col">Статус</th>
                    <th scope="col">Результат</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleHistory.map((match) => (
                    <tr key={match.id}>
                      <th scope="row">{match.name || `#${match.id}`}</th>
                      <td>
                        {match.participant_count} / {match.capacity}
                      </td>
                      <td>
                        <BoardDimensions match={match} />
                      </td>
                      <td>
                        <ListStatus match={match} />
                      </td>
                      <td>
                        {match.status === 'closed' ? (
                          '—'
                        ) : (
                          <button
                            className="match-link"
                            aria-label={`Подробнее о матче «${matchTitle(match)}»`}
                            onClick={() => onOpen(match.id)}
                          >
                            Подробнее <ListIcon name="details" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="match-list-footer">
              <p role="status">
                Показано {visibleHistory.length} из {filteredHistory.length}
              </p>
              {visibleCount < filteredHistory.length && (
                <button
                  type="button"
                  className="match-button"
                  onClick={() => setVisibleCount((count) => count + pageSize)}
                >
                  Загрузить ещё <ListIcon name="down" />
                </button>
              )}
            </div>
          </>
        ) : (
          <p>
            {finished.length
              ? 'Матчей с таким статусом пока нет.'
              : 'Прошедших матчей пока нет.'}
          </p>
        )}
      </section>
    </div>
  )
}
