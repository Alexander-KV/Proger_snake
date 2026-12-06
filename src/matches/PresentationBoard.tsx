import { useState, type CSSProperties, type ReactNode } from 'react'
import SnakeLayer, { type SnakePlayback } from '../arena/SnakeLayer'
import type { Arena, ObjectKind } from '../training/api'
import { arenaObjects } from '../training/mapDraft'
import { broadcastColors } from './presentationColors'

type BoardProps = Pick<
  Arena,
  | 'width'
  | 'height'
  | 'tick'
  | 'snakes'
  | 'food'
  | 'obstacles'
  | 'water'
  | 'poison'
  | 'powerups'
>

const icons: Record<ObjectKind, { label: string; glyph: ReactNode }> = {
  normal: {
    label: 'Еда',
    glyph: (
      <>
        <circle r=".22" fill="currentColor" />
        <circle cx="-.065" cy="-.07" r=".06" fill="#fff" opacity=".8" />
      </>
    ),
  },
  gold: {
    label: 'Золото',
    glyph: (
      <path
        d="M0 -.33 .27 0 0 .33 -.27 0Z M0 -.13 .11 0 0 .13 -.11 0Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    ),
  },
  poison: {
    label: 'Яд',
    glyph: (
      <>
        <path d="M0 -.32 .32 .25H-.32Z" fill="currentColor" />
        <path
          d="M0 -.1 V.055 M0 .15v.01"
          stroke="#291520"
          strokeWidth=".065"
          strokeLinecap="round"
        />
      </>
    ),
  },
  shield: {
    label: 'Щит',
    glyph: (
      <>
        <path
          d="M0 -.31 .27 -.22V.01Q.24 .22 0 .34Q-.24 .22 -.27 .01V-.22Z"
          fill="currentColor"
        />
        <path
          d="m-.11 .005 .075 .08 .15 -.17"
          fill="none"
          stroke="#123343"
          strokeWidth=".07"
          strokeLinecap="round"
        />
      </>
    ),
  },
  water: {
    label: 'Вода',
    glyph: (
      <>
        <rect
          x="-.47"
          y="-.47"
          width=".94"
          height=".94"
          rx=".13"
          fill="#17344a"
        />
        <path
          d="M-.31 -.07q.105 -.13 .21 0t.21 0t.21 0M-.31 .13q.105 -.13 .21 0t.21 0t.21 0"
          fill="none"
          stroke="currentColor"
          strokeWidth=".04"
          opacity=".78"
        />
      </>
    ),
  },
  obstacle: {
    label: 'Препятствие',
    glyph: (
      <>
        <rect
          x="-.43"
          y="-.43"
          width=".86"
          height=".86"
          rx=".13"
          fill="#354153"
          stroke="#56677d"
          strokeWidth=".045"
        />
        <path
          d="M-.26 -.21H.25M-.26 .03H.1"
          stroke="currentColor"
          strokeWidth=".05"
          opacity=".5"
          strokeLinecap="round"
        />
      </>
    ),
  },
}

export function PresentationLegend() {
  return (
    <ul className="broadcast-legend" aria-label="Обозначения поля">
      {Object.entries(icons).map(([kind, { label, glyph }]) => (
        <li key={kind}>
          <svg
            aria-hidden="true"
            className={`broadcast-object-${kind}`}
            viewBox="-.5 -.5 1 1"
          >
            {glyph}
          </svg>
          {label}
        </li>
      ))}
    </ul>
  )
}

type Effects = {
  previous: BoardProps
  pickups: { key: string; cell: readonly [number, number]; gold: boolean }[]
  defeats: { id: number; line: string; color: string }[]
}

function nextEffects(
  current: Effects,
  board: BoardProps,
  animate: boolean,
): Effects {
  if (animate && current.previous.tick === board.tick)
    return { ...current, previous: board }
  if (!animate || current.previous.tick + 1 !== board.tick)
    return { previous: board, pickups: [], defeats: [] }

  const pickups = current.previous.food
    .filter((food) =>
      board.snakes.some((snake, index) => {
        const old = current.previous.snakes[index]
        return (
          old?.id === snake.id &&
          snake.score > old.score &&
          snake.body[0]?.[0] === food.cell[0] &&
          snake.body[0]?.[1] === food.cell[1]
        )
      }),
    )
    .map(({ cell, kind }) => ({
      key: `${board.tick}-${cell.join(',')}`,
      cell,
      gold: kind === 'gold',
    }))

  const defeats = current.previous.snakes.flatMap((snake, index) => {
    if (!snake.head || board.snakes.find((next) => next.id === snake.id)?.alive)
      return []
    return [
      {
        id: snake.id,
        line:
          'M' +
          [snake.head, ...snake.body].map((cell) => cell.join(' ')).join('L'),
        color: broadcastColors[index],
      },
    ]
  })

  return {
    previous: board,
    pickups: [...current.pickups, ...pickups].slice(-8),
    defeats: [...current.defeats, ...defeats],
  }
}

export default function PresentationBoard({
  board,
  children,
  ...playback
}: {
  board: BoardProps
  children?: ReactNode
} & SnakePlayback) {
  const { width, height, tick, snakes } = board
  const [effects, setEffects] = useState<Effects>({
    previous: board,
    pickups: [],
    defeats: [],
  })
  if (effects.previous !== board)
    setEffects(nextEffects(effects, board, playback.animate ?? true))

  return (
    <section className="broadcast-stage" aria-label="Игровое поле">
      <div
        className="broadcast-board"
        style={{ '--columns': width, '--rows': height } as CSSProperties}
      >
        <svg
          className="broadcast-field"
          aria-hidden="true"
          viewBox={`-.5 -.5 ${width} ${height}`}
        >
          <defs>
            <pattern
              id="broadcast-grid"
              width="1"
              height="1"
              x="-.5"
              y="-.5"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 1V0H1"
                fill="none"
                stroke="#425367"
                strokeWidth=".065"
                opacity=".47"
              />
            </pattern>
          </defs>
          <rect
            x="-.5"
            y="-.5"
            width={width}
            height={height}
            fill="url(#broadcast-grid)"
          />
          {arenaObjects(board).map(({ cell: [x, y], kind }) => (
            <g
              key={`${kind}-${x}-${y}`}
              className={`broadcast-object-${kind}`}
              transform={`translate(${x} ${y})`}
            >
              {icons[kind].glyph}
            </g>
          ))}
          {playback.animate &&
            effects.defeats.map(({ id, line, color }) => (
              <path
                key={id}
                className="broadcast-defeat"
                d={line}
                stroke={color}
              />
            ))}
          {playback.animate &&
            effects.pickups.map(({ key, cell: [x, y], gold }) => (
              <circle
                key={key}
                className="broadcast-pickup"
                cx={x}
                cy={y}
                r=".55"
                fill="none"
                stroke={gold ? '#ffcf77' : '#ff7890'}
                strokeWidth=".09"
              />
            ))}
        </svg>
        <SnakeLayer
          width={width}
          height={height}
          tick={tick}
          snakes={snakes}
          colors={broadcastColors}
          presentation
          {...playback}
        />
        {children}
      </div>
    </section>
  )
}
