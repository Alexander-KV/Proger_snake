import { useEffect, useState } from 'react'

export default function PreparationClock({
  endsAt,
  serverTime,
  isBreak = false,
}: {
  endsAt: number
  serverTime: number
  isBreak?: boolean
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

export function PausedPreparationClock({ remaining }: { remaining: number }) {
  return (
    <ClockFace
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
}: {
  label: string
  seconds?: number
  timeLabel: string
}) {
  const time =
    seconds === undefined
      ? undefined
      : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <div className="preparation-clock">
      <strong>{label}</strong>
      {time !== undefined && (
        <span role="timer" aria-label={`${timeLabel} ${time}`}>
          {time}
        </span>
      )}
    </div>
  )
}
