import type { AccountRole } from '../AuthDialog'
import { useState } from 'react'
import { MatchError, MatchSocket, type MatchSummary } from './socket'
import useMatchSubscription from './useMatchSubscription'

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
  const [actionError, setActionError] = useState<MatchError>()
  const [joining, setJoining] = useState<number>()

  async function join(id: number) {
    setJoining(id)
    setActionError(undefined)
    try {
      const result = await socket.send('join_match', { match_id: id })
      onOpen(result.id)
    } catch (failure) {
      if (failure instanceof MatchError) {
        setActionError(failure)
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
          Повторить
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
  const active = data.matches.filter((match) => match.status !== 'finished')
  const finished = data.matches.filter((match) => match.status === 'finished')

  function renderTable(matches: MatchSummary[], label: string) {
    return (
      <div className="match-table-wrap">
        <table className="match-table" aria-label={label}>
          <thead>
            <tr>
              <th scope="col">Матч</th>
              <th scope="col">Команды</th>
              <th scope="col">Карта</th>
              <th scope="col">Статус</th>
              <th scope="col">Действие</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((match) => {
              const isCurrent = currentMatch === match.id
              const full = match.participant_count >= match.capacity
              const waiting = match.status === 'waiting'
              return (
                <tr key={match.id}>
                  <th scope="row">#{match.id}</th>
                  <td>
                    {match.participant_count} / {match.capacity}
                  </td>
                  <td>
                    {match.board_size} ×{' '}
                    {match.board_height ?? match.board_size}
                  </td>
                  <td>
                    {match.status === 'finished'
                      ? 'Завершён'
                      : match.status === 'countdown'
                        ? 'Отсчёт до старта'
                        : match.status === 'preparing'
                          ? 'Написание алгоритмов'
                          : match.status === 'preparation_paused'
                            ? 'Подготовка на паузе'
                            : match.status === 'break'
                              ? 'Перерыв'
                              : match.status === 'running'
                                ? 'Идёт игра'
                                : full
                                  ? 'Заполнен'
                                  : 'Ожидает команды'}
                  </td>
                  <td>
                    <div className="match-actions">
                      <button
                        className="match-link"
                        onClick={() => onOpen(match.id)}
                      >
                        {match.status === 'finished'
                          ? 'Смотреть итог'
                          : isCurrent || role === 'organizer'
                            ? 'Открыть матч'
                            : 'Наблюдать'}
                      </button>
                      {role === 'participant' &&
                        waiting &&
                        !full &&
                        !hasCurrentMatch && (
                          <button
                            className="match-button is-primary"
                            disabled={!online || joining !== undefined}
                            onClick={() => void join(match.id)}
                          >
                            {joining === match.id
                              ? 'Подключаемся…'
                              : 'Присоединиться'}
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <>
      {actionError && (
        <p className="match-error" role="alert">
          {actionError.message}
        </p>
      )}
      {hasCurrentMatch && (
        <p className="match-current">
          Ваша команда уже в матче.{' '}
          <button className="match-link" onClick={() => onOpen(currentMatch)}>
            Открыть текущий матч
          </button>
        </p>
      )}
      {data.matches.length === 0 ? (
        <div className="match-empty">
          <p>Пока нет матчей.</p>
          {role === 'organizer' ? (
            <button className="match-button is-primary" onClick={onCreate}>
              Создать матч
            </button>
          ) : (
            <button className="match-button is-primary" onClick={onTraining}>
              Перейти к тренировке
            </button>
          )}
        </div>
      ) : (
        <>
          {role === 'organizer' && (
            <div className="match-actions mb-4">
              <button className="match-button is-primary" onClick={onCreate}>
                Создать матч
              </button>
            </div>
          )}
          {active.length > 0 ? (
            renderTable(active, 'Текущие матчи')
          ) : (
            <div className="match-empty">
              <p className="match-muted">Сейчас нет текущих матчей.</p>
              {role === 'participant' && (
                <button className="match-button" onClick={onTraining}>
                  Перейти к тренировке
                </button>
              )}
            </div>
          )}
          {finished.length > 0 && (
            <section
              className="match-history"
              aria-labelledby="finished-matches"
            >
              <h2 id="finished-matches">Завершённые матчи</h2>
              {renderTable(finished, 'Завершённые матчи')}
            </section>
          )}
        </>
      )}
    </>
  )
}
