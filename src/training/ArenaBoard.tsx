import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import MapZoom from '../maps/MapZoom'
import type { Cell } from '../matches/socket'
import useMatchViewportRoom from '../matches/useMatchViewportRoom'
import type { Arena } from './api'

import { arenaColor } from './arenaColors'
import ArenaVisionMask from './ArenaVisionMask'
import { SnakeSegment } from './SnakeSegment'
const legend = {
  normal: 'Обычная еда',
  gold: 'Золотая еда',
  poison: 'Яд',
  obstacle: 'Препятствие',
  water: 'Вода',
  shield: 'Щит',
} as const

const fragmentOffsets = [
  [-36, -30, -85],
  [5, -43, 52],
  [40, -22, 104],
  [-30, 34, 66],
  [13, 43, -108],
  [39, 29, 80],
] as const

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
  visionSnakeId,
  fitViewport = false,
  replay = false,
  heading,
  showDimensions = true,
  fitTrainingPanel = false,
  zoomable = true,
  followSnakeId,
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
  visionSnakeId?: number
  fitViewport?: boolean
  replay?: boolean
  heading?: string
  showDimensions?: boolean
  fitTrainingPanel?: boolean
  zoomable?: boolean
  followSnakeId?: number
}) {
  const field = useRef<HTMLElement>(null)
  const board = useMatchViewportRoom(fitViewport, field)
  const debris = useRef<HTMLDivElement>(null)
  const previousFrame = useRef<Arena | null>(null)
  const { width: arenaWidth, height: arenaHeight } = arena
  const hasControls = !!controls
  const [spectatedId, setSpectatedId] = useState<number>()
  const cameraHead = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const previous = previousFrame.current
    previousFrame.current = arena
    const layer = debris.current
    if (
      !layer ||
      !previous ||
      previous.tick + 1 !== arena.tick ||
      previous.width !== arena.width ||
      previous.height !== arena.height ||
      !motionDuration ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return

    const remaining = new Set(arena.obstacles.map((cell) => cell.join(',')))
    for (const [x, y] of previous.obstacles) {
      if (remaining.has([x, y].join(','))) continue
      const burst = document.createElement('span')
      burst.className = 'arena-cell arena-obstacle-debris'
      burst.style.left = `${(x / arena.width) * 100}%`
      burst.style.top = `${(y / arena.height) * 100}%`
      layer.append(burst)
      const animations = fragmentOffsets.map(([dx, dy, angle], index) => {
        const fragment = document.createElement('span')
        fragment.className = 'arena-obstacle-fragment'
        fragment.style.left = `${14 + (index % 3) * 25}%`
        fragment.style.top = `${index < 3 ? 17 : 51}%`
        burst.append(fragment)
        return fragment.animate(
          [
            { transform: 'none', opacity: 1 },
            {
              transform: `translate(${dx * 4}%, ${dy * 4}%) rotate(${angle}deg)`,
              opacity: 0,
            },
          ],
          {
            duration: Math.min(420, motionDuration),
            easing: 'ease-out',
            fill: 'forwards',
          },
        )
      })
      void Promise.allSettled(
        animations.map((animation) => animation.finished),
      ).then(() => burst.remove())
    }

    return () => {
      for (const fragment of layer.querySelectorAll(
        '.arena-obstacle-fragment',
      )) {
        fragment.getAnimations().forEach((animation) => animation.cancel())
      }
      layer.replaceChildren()
    }
  }, [arena, motionDuration])

  useLayoutEffect(() => {
    const section = field.current
    const arena = board.current
    const panel = section?.parentElement
    if (!fitTrainingPanel || !section || !arena || !panel) return

    const fit = () => {
      if (!panel.clientHeight || !arena.offsetHeight) return
      const sectionBounds = section.getBoundingClientRect()
      const panelBounds = panel.getBoundingClientRect()
      const panelStyle = getComputedStyle(panel)
      const scoreboard = section.nextElementSibling
      const remaining =
        panel.clientHeight -
        (sectionBounds.top -
          panelBounds.top +
          panel.scrollTop -
          panel.clientTop) -
        parseFloat(panelStyle.paddingBlockEnd) -
        (scoreboard
          ? scoreboard.getBoundingClientRect().height +
            parseFloat(panelStyle.rowGap)
          : 0)

      // Панель карты сохраняет собственную высоту, даже когда колонку приходится прокручивать.
      const viewport = arena.querySelector('.map-zoom-viewport') ?? arena
      const nonBoardHeight =
        sectionBounds.height - viewport.getBoundingClientRect().height
      const width = `${Math.floor((Math.max(0, remaining - nonBoardHeight) * arenaWidth) / arenaHeight)}px`
      if (section.style.getPropertyValue('--training-board-width') !== width)
        section.style.setProperty('--training-board-width', width)
    }

    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(panel)
    observer.observe(section)
    for (const element of panel.children) {
      if (element !== section) observer.observe(element)
    }
    fit()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      section.style.removeProperty('--training-board-width')
    }
  }, [fitTrainingPanel, board, arenaWidth, arenaHeight, hasControls])

  const showTick = !replay && !heading
  function position([x, y]: Cell): CSSProperties {
    return {
      left: `${(x / arena.width) * 100}%`,
      top: `${(y / arena.height) * 100}%`,
    }
  }

  const ownSnake = arena.snakes.find((snake) => snake.id === followSnakeId)
  const canSpectate = ownSnake?.alive === false
  const living = canSpectate
    ? arena.snakes.filter((snake) => snake.alive && snake.head)
    : []
  const target = canSpectate
    ? (living.find((snake) => snake.id === spectatedId) ?? living[0])
    : ownSnake

  const camera = ownSnake && (
    <div className="arena-camera">
      {canSpectate && target ? (
        <label>
          Следить за
          <select
            value={target.id}
            onChange={(event) => setSpectatedId(Number(event.target.value))}
          >
            {living.map((snake) => (
              <option key={snake.id} value={snake.id}>
                {snake.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span role="status">
          {canSpectate ? 'Нет живых змеек' : 'Камера следует за вашей змейкой'}
        </span>
      )}
    </div>
  )

  const visionSnake = arena.snakes.find((snake) => snake.id === visionSnakeId)
  const origin = visionSnake?.alive ? visionSnake.body[0] : undefined
  const radius = visionSnake?.vision_radius

  const objects = [
    ...arena.water.map((cell) => ({ cell, kind: 'water' })),
    ...arena.obstacles.map((cell) => ({ cell, kind: 'obstacle' })),
    ...arena.food,
    ...arena.poison.map((cell) => ({ cell, kind: 'poison' })),
    ...arena.powerups,
  ]

  const boardContent = (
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
              data-highlighted={snake.id === highlightedSnakeId || undefined}
              data-skin={snakeSkins?.[snake.id]}
              style={
                {
                  '--snake': snakeColors?.[snake.id] ?? arenaColor(index),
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
                segmentRef={snake.id === target?.id ? cameraHead : undefined}
                cell={snake.head}
                tick={arena.tick}
                duration={motionDuration}
              />
            </div>
          ),
      )}
      <div className="arena-obstacle-effects" ref={debris} />
      {effects}
      {origin && radius !== undefined && (
        <ArenaVisionMask
          origin={origin}
          radius={radius}
          width={arenaWidth}
          height={arenaHeight}
          tick={arena.tick}
          duration={motionDuration}
        />
      )}
    </div>
  )

  return (
    <section
      className="algorithm-field"
      aria-label="Игровая карта"
      ref={field}
      style={
        { '--columns': arena.width, '--rows': arena.height } as CSSProperties
      }
    >
      <div className="match-field-caption">
        <h2>{heading ?? (replay ? 'Повтор раунда' : 'Игровая карта')}</h2>
        {(showDimensions || showTick) && (
          <span>
            {showDimensions && `${arena.width} × ${arena.height}`}
            {showDimensions && showTick && ' · '}
            {showTick && `Такт ${arena.tick}/${lastTick ?? arena.tick_limit}`}
          </span>
        )}
      </div>
      {status}
      <div className="match-arena" ref={board}>
        {zoomable ? (
          <MapZoom
            width={arenaWidth}
            height={arenaHeight}
            focus={
              target?.head
                ? { id: target.id, cell: target.head, element: cameraHead }
                : undefined
            }
            zoomControls={camera}
          >
            {boardContent}
          </MapZoom>
        ) : (
          boardContent
        )}
        {overlay}
      </div>
      {controls && <div className="algorithm-board-controls">{controls}</div>}
      <ul className="arena-legend" aria-label="Обозначения карты">
        {Object.entries(legend).map(([kind, name]) => (
          <li key={kind}>
            <span aria-hidden="true" className={`arena-${kind}`} />
            {replay && kind === 'normal'
              ? 'Еда'
              : replay && kind === 'obstacle'
                ? 'Стена'
                : name}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ArenaResults({
  arena,
  snakeColors,
}: {
  arena: Arena
  snakeColors?: Record<number, string>
}) {
  if (!arena.finished) {
    return (
      <ul className="match-team-list" aria-label="Очки команд">
        {arena.snakes.map((snake, index) => (
          <li key={snake.id}>
            <span>
              <span
                className="match-team-color"
                style={{
                  backgroundColor: snakeColors?.[snake.id] ?? arenaColor(index),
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
      snakeColors?.[snake.id] ?? arenaColor(index),
    ]),
  )
  const winnerId = arena.winners.length === 1 ? arena.winners[0] : undefined
  const winnerNames = arena.snakes
    .filter((snake) => arena.winners.includes(snake.id))
    .map((snake) => snake.name)
  return (
    <div className="match-table-wrap">
      <p className="match-result" role="status">
        {winnerNames.length === 0
          ? 'Победителя нет'
          : `${winnerNames.length > 1 ? 'Ничья' : 'Победитель'} · ${winnerNames.join(', ')}`}
      </p>
      {arena.results.length > 0 && (
        <table
          className="match-table match-results-table"
          aria-label="Результаты матча"
        >
          <thead>
            <tr>
              <th scope="col">Место</th>
              <th scope="col">Команда</th>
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
                  winnerId === undefined
                    ? undefined
                    : row.id === winnerId
                      ? 'winner'
                      : 'loser'
                }
              >
                <td>{row.place}</td>
                <th scope="row">
                  <span className="match-result-team">
                    <span
                      aria-hidden="true"
                      className="match-team-color"
                      style={{ backgroundColor: colors.get(row.id) }}
                    />
                    {row.name}
                  </span>
                </th>
                <td>{row.score}</td>
                <td>{row.length}</td>
                <td>{row.alive ? 'Выжила' : 'Погибла'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
