import { useEffect, useState, type ReactNode } from 'react'

export default function PreparationClock({
  endsAt,
  serverTime,
  isBreak = false,
  roundLabel,
  navigation,
  showTimeLabel = false,
}: {
  endsAt: number
  serverTime: number
  isBreak?: boolean
  roundLabel?: string
  navigation?: ReactNode
  showTimeLabel?: boolean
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
      isBreak={isBreak}
      roundLabel={roundLabel}
      navigation={navigation}
      label={
        isBreak
          ? 'Перерыв'
          : seconds
            ? 'Подготовка алгоритмов'
            : 'Написание завершено. Ожидаем матч…'
      }
      seconds={seconds > 0 ? seconds : undefined}
      timeLabel={`До конца ${isBreak ? 'перерыва' : 'подготовки'}`}
      showTimeLabel={showTimeLabel}
    />
  )
}

export function PausedPreparationClock({
  isBreak = false,
  remaining,
  roundLabel,
  navigation,
}: {
  isBreak?: boolean
  remaining: number
  roundLabel: string
  navigation?: ReactNode
}) {
  return (
    <ClockFace
      roundLabel={roundLabel}
      navigation={navigation}
      isBreak={isBreak}
      label={isBreak ? 'Перерыв на паузе' : 'Подготовка на паузе'}
      seconds={Math.max(0, Math.ceil(remaining))}
      timeLabel={isBreak ? 'Остаток перерыва' : 'До конца подготовки осталось'}
      showTimeLabel
    />
  )
}

function ClockFace({
  isBreak = false,
  label,
  seconds,
  timeLabel,
  showTimeLabel,
  roundLabel,
  navigation,
}: {
  isBreak?: boolean
  label: string
  seconds?: number
  timeLabel: string
  showTimeLabel: boolean
  roundLabel?: string
  navigation?: ReactNode
}) {
  const time =
    seconds === undefined
      ? undefined
      : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const timer = time !== undefined && (
    <span role="timer" aria-label={`${timeLabel} ${time}`}>
      {time}
    </span>
  )
  return (
    <div className="preparation-clock" data-break={isBreak || undefined}>
      <div className="preparation-clock-label">
        {navigation}
        {!navigation && roundLabel && <span>{roundLabel}</span>}
        <strong>{label}</strong>
        {navigation && roundLabel && (
          <span className="preparation-clock-round">{roundLabel}</span>
        )}
      </div>
      {timer &&
        (showTimeLabel ? (
          <div className="preparation-clock-time">
            <span aria-hidden="true">{timeLabel}</span>
            {timer}
          </div>
        ) : (
          timer
        ))}
    </div>
  )
}
