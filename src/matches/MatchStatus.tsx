import type { MatchProgress, MatchRole } from './socket'

const roleLabels: Record<MatchRole, string> = {
  spectator: 'Наблюдатель',
  participant: 'Участник',
  organizer: 'Организатор',
}

export function MatchRoleLabel({ role }: { role: MatchRole }) {
  return <>{roleLabels[role]}</>
}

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
  showProgress = true,
}: {
  match: MatchProgress
  full?: boolean
  showProgress?: boolean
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
      {showProgress && total > 1 && played < total && (
        <small className="match-round-progress">
          <MatchRoundProgress match={match} />
        </small>
      )}
    </>
  )
}

export function MatchRoundProgress({ match }: { match: MatchProgress }) {
  const {
    status,
    round_count: total,
    round_number: round,
    played_rounds: played,
  } = match
  const inRound =
    status === 'running' ||
    status === 'countdown' ||
    status === 'preparing' ||
    status === 'preparation_paused'

  return (
    <>
      {inRound ? `Раунд ${round} из ${total} · ` : ''}
      Сыграно {played} из {total}
    </>
  )
}
