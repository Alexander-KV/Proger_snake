import type { MatchLobbyData } from './socket'

export default function MatchControls({
  data,
  disabled,
  onStart,
  onCancelCountdown,
  onResumeCountdown,
  onStartEarly,
  onPausePreparation,
  onResumePreparation,
  onCancelMatch,
}: {
  data: MatchLobbyData
  disabled: boolean
  onStart: () => void
  onCancelCountdown: () => void
  onResumeCountdown: () => void
  onStartEarly: () => void
  onPausePreparation: () => void
  onResumePreparation: () => void
  onCancelMatch: () => void
}) {
  const countdownPaused = data.countdown_remaining_seconds != null
  const enoughPlayers = data.participant_count >= data.minimum_players

  return (
    <section className="match-controls" aria-labelledby="match-controls-title">
      <h3 id="match-controls-title">Управление матчем</h3>
      {data.status === 'waiting' && (
        <>
          <p id="match-start-hint" className="match-muted">
            {enoughPlayers
              ? 'После подготовки матч начнётся автоматически.'
              : `Для старта нужны минимум ${data.minimum_players} команды.`}
          </p>
          <button
            type="button"
            className="match-button is-primary"
            aria-describedby="match-start-hint"
            disabled={disabled || !enoughPlayers}
            onClick={onStart}
          >
            Начать подготовку
          </button>
        </>
      )}
      {data.status === 'preparation_paused' && (
        <button
          className="match-button is-primary"
          disabled={disabled}
          onClick={onResumePreparation}
        >
          Продолжить подготовку
        </button>
      )}
      {data.status === 'preparing' && (
        <>
          <p className="match-muted" id="match-start-early-hint">
            Для игры нужны отправленные алгоритмы хотя бы двух команд.
          </p>
          <div className="match-actions">
            <button
              className="match-button"
              disabled={disabled}
              onClick={onPausePreparation}
            >
              Приостановить подготовку
            </button>
            <button
              className="match-button is-primary"
              disabled={disabled}
              aria-describedby="match-start-early-hint"
              onClick={onStartEarly}
            >
              Начать игру досрочно
            </button>
          </div>
        </>
      )}
      {data.status === 'countdown' && (
        <button
          className="match-button"
          disabled={disabled}
          onClick={countdownPaused ? onResumeCountdown : onCancelCountdown}
        >
          {countdownPaused ? 'Продолжить отсчёт' : 'Остановить отсчёт'}
        </button>
      )}
      <button
        className="match-button match-cancel-button"
        disabled={disabled}
        onClick={onCancelMatch}
      >
        Отменить матч
      </button>
    </section>
  )
}
