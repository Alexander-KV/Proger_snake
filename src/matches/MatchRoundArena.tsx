import { useEffect, useState, type ReactNode } from 'react'
import { ArenaBoard } from '../training/ArenaBoard'
import type { Arena } from '../training/api'
import MatchCountdown from './MatchCountdown'
import type { MatchLobbyData } from './socket'
import type useMatchPlayback from './useMatchPlayback'

const introDuration = 3000

export default function MatchRoundArena({
  data,
  arena,
  status,
  playback,
}: {
  data: MatchLobbyData
  arena: Arena
  status: ReactNode
  playback: ReturnType<typeof useMatchPlayback>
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

  const reviewing = playback.paused && !playback.catchingUp && !playback.playing
  const controls = (
    <>
      {playback.available && (
        <div
          className="match-actions match-playback"
          role="group"
          aria-label="Просмотр матча"
        >
          <button
            type="button"
            className="match-button"
            onClick={reviewing ? playback.resume : playback.pause}
            disabled={playback.stepping}
          >
            {reviewing
              ? data.status === 'finished'
                ? 'К итогу'
                : 'К прямому эфиру'
              : data.status === 'finished' && !playback.paused
                ? 'Повтор матча'
                : 'Пауза'}
          </button>
          {playback.paused && (
            <>
              <button
                type="button"
                className="match-button"
                disabled={!playback.canBack}
                onClick={() => playback.step(-1)}
              >
                Назад
              </button>
              <button
                type="button"
                className="match-button"
                disabled={!playback.canForward}
                onClick={() => playback.step(1)}
              >
                Вперёд
              </button>
              {reviewing && (
                <button
                  type="button"
                  className="match-button"
                  disabled={!playback.canForward}
                  onClick={playback.play}
                >
                  Воспроизвести
                </button>
              )}
              {data.first_replay_tick !== null && data.arena && (
                <div className="match-timeline">
                  <label>
                    Такт {playback.position} из {data.arena.tick}
                    <input
                      type="range"
                      min={data.first_replay_tick}
                      max={data.arena.tick}
                      aria-label="Такт повтора"
                      value={playback.position}
                      onChange={(event) =>
                        playback.seek(event.currentTarget.valueAsNumber)
                      }
                    />
                  </label>
                  <label className="arena-speed">
                    Скорость
                    <select
                      value={playback.speed}
                      disabled={playback.catchingUp}
                      onChange={(event) =>
                        playback.setSpeed(Number(event.target.value))
                      }
                    >
                      {[0.5, 1, 2, 4].map((rate) => (
                        <option key={rate} value={rate}>
                          {rate.toLocaleString('ru-RU')}×
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="match-muted" role="status">
                    {playback.catchingUp
                      ? 'Ускоренный просмотр'
                      : playback.playing
                        ? 'Просмотр повтора'
                        : playback.stepping
                          ? 'Загрузка…'
                          : 'На паузе'}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {playback.error && (
        <p className="match-error" role="alert">
          {playback.error}
        </p>
      )}
    </>
  )
  const finished = data.status === 'finished'

  return (
    <ArenaBoard
      arena={arena}
      motionDuration={playback.duration}
      status={
        finished ? (
          status
        ) : (
          <>
            {status}
            {controls}
          </>
        )
      }
      controls={finished ? controls : undefined}
      overlay={overlay}
      highlightedSnakeId={
        showIntro && mySnake && mySnake.alive ? mySnake.id : undefined
      }
      snakeColors={data.snake_colors}
      snakeSkins={data.snake_skins}
    />
  )
}
