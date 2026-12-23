import { useEffect, useState, type ReactNode } from 'react'
import { ArenaBoard } from '../training/ArenaBoard'
import type { Arena } from '../training/api'
import MatchCountdown from './MatchCountdown'
import MatchPlaybackControls from './MatchPlaybackControls'
import type { MatchLobbyData } from './socket'
import type useMatchPlayback from './useMatchPlayback'

const introDuration = 3000

export default function MatchRoundArena({
  data,
  arena,
  status,
  playback,
  archived = false,
}: {
  data: MatchLobbyData
  arena: Arena
  status: ReactNode
  playback: ReturnType<typeof useMatchPlayback>
  archived?: boolean
}) {
  const startedAt = data.round_started_at
  const [intro, setIntro] = useState({ startedAt, visible: startedAt !== null })

  if (intro.startedAt !== startedAt) {
    setIntro({ startedAt, visible: startedAt !== null })
  }

  useEffect(() => {
    if (startedAt === null || !intro.visible) return
    const serverTime = data.server_time
    const remaining = introDuration - (serverTime - startedAt) * 1000
    const timer = window.setTimeout(
      () => setIntro({ startedAt, visible: false }),
      Math.max(0, remaining),
    )
    return () => window.clearTimeout(timer)
  }, [startedAt, intro.visible, data.server_time])

  const showIntro =
    data.status === 'running' &&
    !playback.paused &&
    startedAt !== null &&
    intro.visible &&
    (data.server_time - startedAt) * 1000 < introDuration
  const mySnake =
    data.my_role === 'participant' &&
    arena.snakes.find((snake) => snake.id === data.my_team_id)
  const overlay =
    data.starts_at !== null ? (
      <MatchCountdown
        key={data.starts_at}
        startsAt={data.starts_at}
        serverTime={data.server_time}
      />
    ) : showIntro ? (
      <div className="match-start-banner" role="status">
        {mySnake ? 'Наблюдай за своим алгоритмом!' : 'Матч начался!'}
      </div>
    ) : null

  const controls = (
    <MatchPlaybackControls
      data={data}
      playback={playback}
      archived={archived}
    />
  )
  const finished = data.status === 'finished'

  return (
    <ArenaBoard
      arena={arena}
      fitViewport
      motionDuration={playback.duration}
      status={
        finished ? (
          archived ? (
            controls
          ) : (
            status
          )
        ) : (
          <>
            {status}
            {controls}
          </>
        )
      }
      controls={finished && !archived ? controls : undefined}
      overlay={overlay}
      highlightedSnakeId={
        showIntro && mySnake && mySnake.alive ? mySnake.id : undefined
      }
      snakeColors={data.snake_colors}
      snakeSkins={data.snake_skins}
    />
  )
}
