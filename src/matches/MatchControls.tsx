import { useState } from 'react'
import { preparationMinutes } from './settings'
import type { MatchLobbyData } from './socket'

export default function MatchControls({
  data,
  disabled,
  onStart,
  onCancelCountdown,
  onCancelPreparation,
  onCancelMatch,
}: {
  data: MatchLobbyData
  disabled: boolean
  onStart: (minutes: number) => void
  onCancelCountdown: () => void
  onCancelPreparation: () => void
  onCancelMatch: () => void
}) {
  const [minutes, setMinutes] = useState('10')
  const enoughPlayers = data.participant_count >= data.minimum_players
  const betweenRounds = (data.championship?.round_number ?? 1) > 1
  const validDuration =
    /^\d+$/.test(minutes) &&
    Number(minutes) >= preparationMinutes.min &&
    Number(minutes) <= preparationMinutes.max

  return (
    <section className="match-controls" aria-labelledby="match-controls-title">
      <h3 id="match-controls-title">Управление матчем</h3>
      {data.status === 'waiting' && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!disabled && enoughPlayers && validDuration)
              onStart(Number(minutes))
          }}
        >
          <label htmlFor="match-preparation-minutes">
            Время на написание алгоритма, мин.
          </label>
          <input
            id="match-preparation-minutes"
            type="number"
            {...preparationMinutes}
            step={1}
            required
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
            aria-describedby="match-start-hint"
          />
          <p id="match-start-hint" className="match-muted">
            {enoughPlayers
              ? data.championship
                ? 'После подготовки автоматически начнётся первый раунд.'
                : 'После подготовки матч начнётся автоматически.'
              : `Для старта нужны минимум ${data.minimum_players} команды.`}
          </p>
          <button
            className="match-button is-primary"
            disabled={disabled || !enoughPlayers || !validDuration}
          >
            Начать подготовку
          </button>
        </form>
      )}
      {data.status === 'preparing' && !betweenRounds && (
        <button
          className="match-button"
          disabled={disabled}
          onClick={onCancelPreparation}
        >
          Остановить подготовку
        </button>
      )}
      {data.status === 'countdown' && (
        <button
          className="match-button"
          disabled={disabled}
          onClick={onCancelCountdown}
        >
          Остановить отсчёт
        </button>
      )}
      <button
        className="match-link"
        disabled={disabled}
        onClick={onCancelMatch}
      >
        Отменить матч
      </button>
    </section>
  )
}
