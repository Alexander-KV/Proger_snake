import { useState, type ReactNode } from 'react'
import NumberField from '../components/NumberField'
import type { MatchLobbyData } from './socket'

export default function TournamentControls({
  children,
  data,
  disabled,
  act,
}: {
  children: ReactNode
  data: MatchLobbyData
  disabled: boolean
  act: (
    action: 'change_timer' | 'plan_pause',
    payload: object,
  ) => Promise<boolean>
}) {
  const [minutes, setMinutes] = useState<number | ''>(15)
  const onBreak = data.status === 'break'
  const held = data.break_remaining_seconds != null
  const canPlan = !onBreak && data.round_number < data.round_schedule.length
  const planned =
    data.round_schedule[data.round_number - 1].pause_after ?? false
  const expected =
    data.break_remaining_seconds ??
    data.break_ends_at ??
    data.preparation_remaining_seconds ??
    data.preparation_ends_at
  const invalid =
    minutes === '' || !Number.isInteger(minutes) || minutes < 1 || minutes > 120
  function timer(
    operation: 'add' | 'set' | 'pause' | 'resume',
    amount?: number | '',
  ) {
    void act('change_timer', {
      round_number: data.round_number,
      phase: data.status,
      expected_seconds: expected,
      operation,
      minutes: amount,
    })
  }
  return (
    <fieldset
      className="match-round-section tournament-tools"
      disabled={disabled}
    >
      <legend>Управление турниром</legend>
      {expected != null && (
        <>
          {onBreak && (
            <button
              className="match-button is-primary"
              onClick={() => timer(held ? 'resume' : 'pause')}
            >
              {held ? 'Продолжить' : 'Пауза перерыва'}
            </button>
          )}
          <span>{onBreak ? 'Перерыв' : 'Подготовка'}</span>
          {[5, 10].map((value) => (
            <button
              key={value}
              className="match-button"
              onClick={() => timer('add', value)}
            >
              +{value} мин
            </button>
          ))}
          <details>
            <summary>Другое время</summary>
            <div className="match-actions">
              <NumberField
                label="Минуты"
                value={minutes}
                min={1}
                max={120}
                required
                onValueChange={setMinutes}
              />
              <button
                className="match-button"
                disabled={invalid}
                onClick={() => timer('add', minutes)}
              >
                Добавить
              </button>
              {onBreak && (
                <button
                  className="match-button"
                  disabled={invalid}
                  onClick={() => timer('set', minutes)}
                >
                  Задать остаток
                </button>
              )}
            </div>
          </details>
        </>
      )}
      {canPlan && (
        <label className="plan-check">
          <input
            type="checkbox"
            checked={planned}
            onChange={(event) =>
              void act('plan_pause', {
                round_number: data.round_number,
                enabled: event.target.checked,
              })
            }
          />
          Пауза после раунда {data.round_number}
        </label>
      )}
      {children}
    </fieldset>
  )
}
