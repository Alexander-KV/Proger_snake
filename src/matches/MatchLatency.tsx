import { useEffect, useState } from 'react'
import type { MatchSocket } from './socket'

const warningThreshold = 300
const pingTimeout = 1000
const pingInterval = 2000

export default function MatchLatency({
  socket,
  online,
  tick,
  tickDuration,
  runnerWaiting,
}: {
  socket: MatchSocket
  online: boolean
  tick: number
  tickDuration: number
  runnerWaiting: boolean
}) {
  const [ping, setPing] = useState<number>()
  const [slow, setSlow] = useState(false)
  const [stalledTick, setStalledTick] = useState<number>()

  useEffect(() => {
    if (!online) return
    let active = true
    let warningTimer = 0
    let nextProbe = 0

    async function probe() {
      const start = performance.now()
      warningTimer = window.setTimeout(() => setSlow(true), pingTimeout)
      try {
        await socket.send('ping', {})
        if (!active) return
        const elapsed = Math.round(performance.now() - start)
        setPing(elapsed)
        setSlow(elapsed >= warningThreshold)
      } catch {
        if (active) setSlow(true)
      } finally {
        window.clearTimeout(warningTimer)
        if (active) nextProbe = window.setTimeout(probe, pingInterval)
      }
    }

    void probe()
    return () => {
      active = false
      window.clearTimeout(warningTimer)
      window.clearTimeout(nextProbe)
    }
  }, [socket, online])

  useEffect(() => {
    const timer = window.setTimeout(
      () => setStalledTick(tick),
      Math.max(1000, tickDuration * 4),
    )
    return () => window.clearTimeout(timer)
  }, [tick, tickDuration])

  return (
    <div className="match-latency">
      <span>Пинг · {online && ping !== undefined ? `${ping} мс` : '—'}</span>
      <span role="status">
        {!online
          ? 'Связь прервана. Восстанавливаем подключение…'
          : slow
            ? 'Высокая задержка сети. Обновления могут запаздывать.'
            : ping !== undefined && stalledTick === tick && !runnerWaiting
              ? 'Сервер задерживает обновление матча.'
              : ''}
      </span>
    </div>
  )
}
