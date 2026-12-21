import type { MatchProgress } from './socket'

const labels: Record<MatchProgress['status'], string> = {
  waiting: 'Ожидает команды',
  preparing: 'Написание алгоритмов',
  preparation_paused: 'Подготовка на паузе',
  countdown: 'Отсчёт до старта',
  running: 'Идёт игра',
  break: 'Перерыв',
  finished: 'Завершён',
  closed: 'Отменён',
}

export default function MatchStatus({
  match,
  full = false,
}: {
  match: MatchProgress
  full?: boolean
}) {
  const {
    status,
    round_count: total,
    round_number: round,
    played_rounds: played,
  } = match
  let label = labels[status]
  if (status === 'waiting' && full) label = 'Заполнен'
  if (status === 'finished') {
    if (played === 0) label = 'Не состоялся'
    else if (round < total) label = 'Завершён досрочно'
  }

  return (
    <>
      {label}
      {total > 1 && played < total && (
        <small className="match-round-progress">
          {status === 'running' ||
          status === 'countdown' ||
          status === 'preparing' ||
          status === 'preparation_paused'
            ? `Раунд ${round} из ${total} · `
            : ''}
          Сыграно {played} из {total}
        </small>
      )}
    </>
  )
}
