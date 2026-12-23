import { useEffect, useState } from 'react'

export default function MatchCountdown({
  startsAt,
  serverTime,
}: {
  startsAt: number
  serverTime: number
}) {
  const [deadline] = useState(
    () => performance.now() + (startsAt - serverTime) * 1000,
  )
  const [seconds, setSeconds] = useState(() =>
    Math.max(0, Math.ceil(startsAt - serverTime)),
  )

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSeconds(Math.max(0, Math.ceil((deadline - performance.now()) / 1000)))
    }, 100)
    return () => window.clearInterval(timer)
  }, [deadline])

  return (
    <div className="match-countdown" role="status">
      {seconds > 0 ? (
        <div className="match-countdown-card">
          <span>Начало через</span>
          <strong key={seconds}>{seconds}</strong>
        </div>
      ) : (
        <span className="match-countdown-card">Ожидаем старта…</span>
      )}
    </div>
  )
}

export function CountdownPausedNotice({ remaining }: { remaining: number }) {
  return (
    <p className="match-countdown-notice" role="status">
      Организатор приостановил отсчёт. До старта осталось {Math.ceil(remaining)}{' '}
      с.
    </p>
  )
}
