import { useEffect, useState } from 'react'
import {
  MatchError,
  MatchSocket,
  type MatchSnapshot,
  type MatchView,
} from './socket'

export default function useMatchSubscription(
  socket: MatchSocket,
  view: MatchView,
) {
  const [snapshot, setSnapshot] = useState<{
    data: MatchSnapshot
    subscriptionId: string
    receivedAt: number
  }>()
  const [error, setError] = useState<MatchError>()
  const [attempt, setAttempt] = useState(0)
  const matchId = view.view === 'lobby' ? view.match_id : undefined

  useEffect(
    () =>
      socket.subscribe(
        matchId === undefined
          ? { view: 'list' }
          : { view: 'lobby', match_id: matchId },
        (data, subscriptionId) => {
          setSnapshot({ data, subscriptionId, receivedAt: performance.now() })
          setError(undefined)
        },
        (failure) => {
          setSnapshot(undefined)
          setError(failure)
        },
      ),
    [socket, matchId, attempt],
  )

  function retry() {
    setError(undefined)
    setAttempt((previous) => previous + 1)
  }

  return { ...snapshot, error, retry }
}
