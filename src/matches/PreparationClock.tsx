import { useEffect, useState } from 'react'

export default function PreparationClock({
  endsAt,
  serverTime,
  roundNumber,
}: {
  endsAt: number
  serverTime: number
  roundNumber?: number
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

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const phase = roundNumber
    ? `Подготовка к раунду ${roundNumber}`
    : 'Подготовка алгоритмов'
  const countdown = roundNumber ? `До раунда ${roundNumber}` : 'До матча'
  return (
    <div className="preparation-clock">
      <strong>
        {seconds
          ? phase
          : roundNumber
            ? 'Подготовка завершена. Ожидаем раунд…'
            : 'Подготовка завершена. Ожидаем матч…'}
      </strong>
      {seconds > 0 && (
        <span role="timer" aria-label={`${countdown} ${time}`}>
          {time}
        </span>
      )}
    </div>
  )
}
