import { useId, type CSSProperties, type ReactNode } from 'react'
import MapZoom from '../maps/MapZoom'
import { SnakeSegment } from '../training/SnakeSegment'
import MatchCountdown from './MatchCountdown'
import type { Cell, MatchLobbyData } from './socket'
import useMatchViewportRoom from './useMatchViewportRoom'

const teamColors = ['#8ce65d', '#58b9ff', '#ff9f61', '#d8a8ff']

function position([x, y]: Cell): CSSProperties {
  return { gridColumn: x + 1, gridRow: y + 1 }
}

export default function MatchArena({
  data,
  status,
}: {
  data: MatchLobbyData
  status?: ReactNode
}) {
  const game = data.game
  const titleId = useId()
  const board = useMatchViewportRoom(true)

  return (
    <section className="match-field" aria-labelledby={titleId}>
      <div className="match-field-caption">
        <h2 id={titleId} tabIndex={-1}>
          {data.status === 'waiting' ? 'Размер карты' : 'Игровая карта'}
        </h2>
        {game && <span>Такт {game.tick}</span>}
      </div>
      {status}
      <div
        className="match-arena"
        ref={board}
        style={
          {
            '--columns': data.board_size,
            '--rows': data.board_height ?? data.board_size,
          } as CSSProperties
        }
      >
        <MapZoom
          width={data.board_size}
          height={data.board_height ?? data.board_size}
        >
          <div aria-hidden="true" className="match-board">
            {game?.food && (
              <span className="match-food" style={position(game.food)} />
            )}
            {game?.snakes.flatMap((snake, index) =>
              snake.body.map((cell, segment) => (
                <SnakeSegment
                  className={
                    segment === 0 ? 'match-snake-head' : 'match-snake-body'
                  }
                  key={`${snake.team_id}-${segment}`}
                  cell={cell}
                  tick={game.tick}
                  duration={data.tick_duration_ms}
                  color={teamColors[index % teamColors.length]}
                />
              )),
            )}
          </div>
        </MapZoom>
        {data.starts_at !== null && (
          <MatchCountdown
            key={data.starts_at}
            startsAt={data.starts_at}
            serverTime={data.server_time}
          />
        )}
      </div>
    </section>
  )
}
