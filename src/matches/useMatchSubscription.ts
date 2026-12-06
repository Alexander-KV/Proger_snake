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
  const kind = view.view
  const matchId = view.view === 'list' ? undefined : view.match_id

  useEffect(
    () =>
      socket.subscribe(
        matchId === undefined
          ? { view: 'list' }
          : {
              view: kind === 'presentation' ? 'presentation' : 'lobby',
              match_id: matchId,
            },
        (data, subscriptionId) => {
          setSnapshot({ data, subscriptionId, receivedAt: performance.now() })
          setError(undefined)
        },
        (failure) => {
          setSnapshot(undefined)
          setError(failure)
        },
      ),
    [socket, kind, matchId, attempt],
  )

  function retry() {
    setError(undefined)
    setAttempt((previous) => previous + 1)
  }

  return { ...snapshot, error, retry }
}
