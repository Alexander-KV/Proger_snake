import { useId, type CSSProperties, type ReactNode } from 'react'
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
        <span>
          {data.board_size} × {data.board_height ?? data.board_size}
          {game && ` · Такт ${game.tick}`}
        </span>
      </div>
      {status}
      <div
        className="match-arena"
        ref={board}
        style={
          {
            '--board-size': data.board_size,
            '--board-height': data.board_height ?? data.board_size,
          } as CSSProperties
        }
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
                color={teamColors[index]}
              />
            )),
          )}
        </div>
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

export function MatchScores({
  game,
  finished,
  organizerId,
}: {
  game: NonNullable<MatchLobbyData['game']>
  finished: boolean
  organizerId: number
}) {
  const winnerNames = game.snakes
    .filter((snake) => game.winners.includes(snake.team_id))
    .map((snake) => snake.name)
    .join(', ')

  return (
    <>
      {finished && (
        <p className="match-result" role="status">
          {game.winners.length === 1 ? 'Победитель' : 'Ничья'} · {winnerNames}
        </p>
      )}
      <ul className="match-team-list" aria-label="Очки команд">
        {game.snakes.map((snake, index) => (
          <li
            key={snake.team_id}
            data-outcome={
              finished && game.winners.length === 1
                ? game.winners.includes(snake.team_id)
                  ? 'winner'
                  : 'loser'
                : undefined
            }
          >
            <span>
              <span
                className="match-team-color"
                style={{ backgroundColor: teamColors[index] }}
              />
              {snake.name}
              {snake.team_id === organizerId && (
                <span className="match-muted"> · Организатор</span>
              )}
            </span>
            <span>
              {snake.score}
              {!snake.alive && ' · Выбыла'}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}
