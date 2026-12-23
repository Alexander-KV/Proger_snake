import type { CSSProperties, ReactNode } from 'react'
import type { Cell } from '../matches/socket'
import useMatchViewportRoom from '../matches/useMatchViewportRoom'
import type { Arena } from './api'

import { arenaColors } from './arenaColors'
import { SnakeSegment } from './SnakeSegment'
const legend = {
  normal: 'Обычная еда',
  gold: 'Золотая еда',
  poison: 'Яд',
  obstacle: 'Препятствие',
  water: 'Вода',
  shield: 'Щит',
} as const

export function ArenaBoard({
  arena,
  snakeColors,
  snakeSkins,
  motionDuration,
  lastTick,
  status,
  controls,
  overlay,
  effects,
  highlightedSnakeId,
  fitViewport = false,
}: {
  arena: Arena
  snakeColors?: Record<number, string>
  snakeSkins?: Record<number, number>
  motionDuration: number
  lastTick?: number
  status?: ReactNode
  controls?: ReactNode
  overlay?: ReactNode
  effects?: ReactNode
  highlightedSnakeId?: number
  fitViewport?: boolean
}) {
  const board = useMatchViewportRoom(fitViewport)
  function position([x, y]: Cell): CSSProperties {
    return {
      left: `${(x / arena.width) * 100}%`,
      top: `${(y / arena.height) * 100}%`,
    }
  }

  const objects = [
    ...arena.water.map((cell) => ({ cell, kind: 'water' })),
    ...arena.obstacles.map((cell) => ({ cell, kind: 'obstacle' })),
    ...arena.food,
    ...arena.poison.map((cell) => ({ cell, kind: 'poison' })),
    ...arena.powerups,
  ]

  return (
    <section className="algorithm-field" aria-label="Игровая карта">
      <div className="match-field-caption">
        <h2>Игровая карта</h2>
        <span>
          {arena.width} × {arena.height} · Такт {arena.tick}/
          {lastTick ?? arena.tick_limit}
        </span>
      </div>
      {status}
      <div
        className="match-arena"
        ref={board}
        style={
          {
            '--columns': arena.width,
            '--rows': arena.height,
          } as CSSProperties
        }
      >
        <div aria-hidden="true" className="algorithm-board">
          {objects.map(({ cell, kind }) => (
            <span
              key={cell.join(',')}
              className={`arena-cell arena-${kind}`}
              style={position(cell)}
            />
          ))}
          {arena.snakes.map(
            (snake, index) =>
              snake.head && (
                <div
                  key={snake.id}
                  data-highlighted={
                    snake.id === highlightedSnakeId || undefined
                  }
                  data-skin={snakeSkins?.[snake.id]}
                  style={
                    {
                      '--snake': snakeColors?.[snake.id] ?? arenaColors[index],
                    } as CSSProperties
                  }
                >
                  {snake.body.map((cell, segment) =>
                    segment > 0 || snake.movement?.progress ? (
                      <SnakeSegment
                        key={segment}
                        className="arena-cell arena-body"
                        cell={cell}
                        tick={arena.tick}
                        duration={motionDuration}
                      />
                    ) : null,
                  )}
                  <SnakeSegment
                    className={`arena-cell arena-head${snake.effects?.shield_ticks ? ' is-shielded' : ''}`}
                    cell={snake.head}
                    tick={arena.tick}
                    duration={motionDuration}
                  />
                </div>
              ),
          )}
          {effects}
        </div>
        {overlay}
      </div>
      <ul className="arena-legend" aria-label="Обозначения карты">
        {Object.entries(legend).map(([kind, name]) => (
          <li key={kind}>
            <span aria-hidden="true" className={`arena-${kind}`} />
            {name}
          </li>
        ))}
      </ul>
      {controls}
    </section>
  )
}

export function ArenaResults({
  arena,
  training = false,
  snakeColors,
  archived = false,
}: {
  arena: Arena
  training?: boolean
  snakeColors?: Record<number, string>
  archived?: boolean
}) {
  if (!arena.finished) {
    return (
      <ul
        className="match-team-list"
        aria-label={training ? 'Очки змеек' : 'Очки команд'}
      >
        {arena.snakes.map((snake, index) => (
          <li key={snake.id}>
            <span>
              <span
                className="match-team-color"
                style={{
                  backgroundColor:
                    snakeColors?.[snake.id] ?? arenaColors[index],
                }}
              />
              {snake.name}
            </span>
            <span>
              {snake.score} очк. · {snake.length} кл.
              {!snake.alive
                ? ' · Погибла'
                : snake.effects?.shield_ticks
                  ? ` · Щит (${snake.effects.shield_ticks})`
                  : snake.movement?.slowed
                    ? ' · Замедлена'
                    : ''}
            </span>
          </li>
        ))}
      </ul>
    )
  }
  const colors = new Map(
    arena.snakes.map((snake, index) => [
      snake.id,
      snakeColors?.[snake.id] ?? arenaColors[index],
    ]),
  )
  const winnerId = arena.winners.length === 1 ? arena.winners[0] : undefined
  const winnerNames = arena.snakes
    .filter((snake) => arena.winners.includes(snake.id))
    .map((snake) => snake.name)
  return (
    <div
      className={
        archived ? 'match-table-wrap match-history-results' : 'match-table-wrap'
      }
    >
      {archived && (
        <h2 className="match-history-results-title">Результаты раунда</h2>
      )}
      <p className="match-result" role="status">
        {winnerNames.length === 0
          ? 'Победителя нет'
          : `${winnerNames.length > 1 ? 'Ничья' : 'Победитель'} · ${winnerNames.join(', ')}`}
      </p>
      {arena.results.length > 0 && (
        <table
          className={
            training ? 'match-table' : 'match-table match-results-table'
          }
          aria-label={archived ? 'Результаты раунда' : 'Результаты матча'}
        >
          <thead>
            <tr>
              <th scope="col">Место</th>
              <th scope="col">{training ? 'Змейка' : 'Команда'}</th>
              <th scope="col">Очки</th>
              <th scope="col">Длина</th>
              <th scope="col">Статус</th>
            </tr>
          </thead>
          <tbody>
            {arena.results.map((row) => (
              <tr
                key={row.id}
                data-outcome={
                  archived
                    ? arena.winners.includes(row.id)
                      ? 'winner'
                      : undefined
                    : winnerId === undefined
                      ? undefined
                      : row.id === winnerId
                        ? 'winner'
                        : 'loser'
                }
              >
                <td>{row.place}</td>
                <th scope="row">
                  {training ? (
                    row.name
                  ) : (
                    <span className="match-result-team">
                      <span
                        aria-hidden="true"
                        className="match-team-color"
                        style={{ backgroundColor: colors.get(row.id) }}
                      />
                      {row.name}
                    </span>
                  )}
                </th>
                <td>{row.score}</td>
                <td>{row.length}</td>
                <td
                  data-survival={
                    archived ? (row.alive ? 'alive' : 'dead') : undefined
                  }
                >
                  {row.alive ? 'Выжила' : 'Погибла'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
