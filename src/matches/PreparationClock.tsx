import { useEffect, useState } from 'react'

export default function PreparationClock({
  endsAt,
  serverTime,
  isBreak = false,
  roundLabel,
}: {
  endsAt: number
  serverTime: number
  isBreak?: boolean
  roundLabel?: string
}) {
  const [deadline] = useState(
    () => performance.now() + (endsAt - serverTime) * 1000,
  )
  const [seconds, setSeconds] = useState(() =>
    Math.max(0, Math.ceil(endsAt - serverTime)),
  )

  useEffect(() => {
    const timer = window.setInterval(
      () =>
        setSeconds(
          Math.max(0, Math.ceil((deadline - performance.now()) / 1000)),
        ),
      250,
    )
    return () => window.clearInterval(timer)
  }, [deadline])

  return (
    <ClockFace
      roundLabel={roundLabel}
      label={
        isBreak
          ? 'Перерыв'
          : seconds
            ? 'Подготовка алгоритмов'
            : 'Написание завершено. Ожидаем матч…'
      }
      seconds={seconds > 0 ? seconds : undefined}
      timeLabel={`До конца ${isBreak ? 'перерыва' : 'подготовки'}`}
    />
  )
}

export function PausedPreparationClock({
  remaining,
  roundLabel,
}: {
  remaining: number
  roundLabel: string
}) {
  return (
    <ClockFace
      roundLabel={roundLabel}
      label="Подготовка на паузе"
      seconds={Math.max(0, Math.ceil(remaining))}
      timeLabel="До конца подготовки осталось"
    />
  )
}

function ClockFace({
  label,
  seconds,
  timeLabel,
  roundLabel,
}: {
  label: string
  seconds?: number
  timeLabel: string
  roundLabel?: string
}) {
  const time =
    seconds === undefined
      ? undefined
      : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <div className="preparation-clock">
      <div className="preparation-clock-label">
        {roundLabel && <span>{roundLabel}</span>}
        <strong>{label}</strong>
      </div>
      {time !== undefined && (
        <span role="timer" aria-label={`${timeLabel} ${time}`}>
          {time}
        </span>
      )}
    </div>
  )
}
