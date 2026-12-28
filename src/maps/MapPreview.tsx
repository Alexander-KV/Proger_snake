import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import MapZoom from './MapZoom'
import type { Cell } from '../matches/socket'
import type { Arena, MapObject, Placement } from '../training/api'
import { arenaColor } from '../training/arenaColors'
import '../training/training.css'
import { cellsBetween, objectNames, placements } from './mapObjects'

export function MapDetails({ arena }: { arena: Arena }) {
  const objects = placements(arena)
  return (
    <p className="map-details">
      {arena.width} × {arena.height} · Стартовых позиций: {arena.snakes.length}
      <br />
      {objects.length
        ? Object.entries(objectNames)
            .flatMap(([kind, label]) => {
              const count = objects.filter((item) => item.kind === kind).length
              return count ? [`${label} · ${count}`] : []
            })
            .join(' / ')
        : 'Без объектов'}
    </p>
  )
}

export default function MapPreview({
  arena,
  objects = placements(arena),
  reserved = [],
  onPaint,
  zoomable = false,
}: {
  arena: Arena
  objects?: Placement[]
  reserved?: Cell[]
  zoomable?: boolean
  onPaint?: (cells: Cell[], continuation?: boolean, erase?: boolean) => void
}) {
  const [cursor, setCursor] = useState(0)
  const stroke = useRef<{ pointerId: number; cell: Cell; erase: boolean }>(
    undefined,
  )
  const board = useRef<HTMLDivElement>(null)
  const { width, height } = arena
  const tiles = new Map<string, { kind: string; color?: string }>(
    objects.map(({ cell, kind }) => [String(cell), { kind }]),
  )
  for (const cell of reserved) tiles.set(String(cell), { kind: 'reserved' })
  arena.snakes.forEach((snake, index) => {
    snake.body.forEach((cell, segment) => {
      tiles.set(String(cell), {
        kind: segment === 0 ? 'head' : 'body',
        color: arenaColor(index),
      })
    })
  })

  const style = {
    '--map-width': width,
    '--map-height': height,
  } as CSSProperties

  function cellAt(event: PointerEvent<HTMLDivElement>): Cell | undefined {
    const bounds = event.currentTarget.getBoundingClientRect()
    const grid = event.currentTarget
    const x = Math.floor(
      ((event.clientX - bounds.left - grid.clientLeft) * width) /
        grid.clientWidth,
    )
    const y = Math.floor(
      ((event.clientY - bounds.top - grid.clientTop) * height) /
        grid.clientHeight,
    )
    if (x >= 0 && x < width && y >= 0 && y < height) return [x, y]
  }

  const grid = !onPaint ? (
    <div className="map-grid" style={style} aria-hidden="true">
      {Array.from(tiles, ([key, tile]) => {
        const [x, y] = key.split(',').map(Number)
        return (
          <span key={key} style={{ gridColumn: x + 1, gridRow: y + 1 }}>
            <MapMarker {...tile} />
          </span>
        )
      })}
    </div>
  ) : (
    <div
      className="map-grid map-grid-editable"
      style={style}
      ref={board}
      aria-label="Клетки карты"
      onPointerDown={(event) => {
        if (
          (event.button !== 0 && event.button !== 2) ||
          !event.isPrimary ||
          stroke.current
        )
          return
        if ((event.target as HTMLElement).closest('button:disabled')) return
        const cell = cellAt(event)
        if (!cell) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const erase = event.button === 2
        stroke.current = { pointerId: event.pointerId, cell, erase }
        onPaint([cell], false, erase)
      }}
      onPointerMove={(event) => {
        const cell = cellAt(event)
        const previous = stroke.current
        if (!previous || previous.pointerId !== event.pointerId) return
        if (!(event.buttons & (previous.erase ? 2 : 1))) {
          event.currentTarget.releasePointerCapture(event.pointerId)
          return
        }
        if (!cell || String(cell) === String(previous.cell)) return
        stroke.current = { ...previous, cell }
        onPaint(cellsBetween(previous.cell, cell), true, previous.erase)
      }}
      onContextMenu={(event) => event.preventDefault()}
      onLostPointerCapture={() => {
        stroke.current = undefined
      }}
    >
      {Array.from({ length: width * height }, (_, index) => {
        const x = index % width
        const y = Math.floor(index / width)
        const tile = tiles.get(String([x, y]))
        const kind = tile?.kind
        const locked = kind === 'head' || kind === 'body' || kind === 'reserved'
        const label = locked
          ? 'Стартовая клетка'
          : kind
            ? objectNames[kind as MapObject]
            : 'Пустая клетка'
        return (
          <button
            key={index}
            type="button"
            data-tile={kind}
            tabIndex={index === Math.min(cursor, width * height - 1) ? 0 : -1}
            aria-label={`${x + 1}, ${y + 1}. ${label}`}
            aria-disabled={locked}
            onFocus={() => setCursor(index)}
            onClick={(event) => {
              if (!locked && event.detail === 0) onPaint([[x, y]])
            }}
            onKeyDown={(event) => {
              const moves: Record<string, number> = {
                ArrowLeft: x > 0 ? -1 : 0,
                ArrowRight: x < width - 1 ? 1 : 0,
                ArrowUp: y > 0 ? -width : 0,
                ArrowDown: y < height - 1 ? width : 0,
              }
              if (!(event.key in moves)) return
              event.preventDefault()
              const next = board.current?.children[index + moves[event.key]]
              if (next instanceof HTMLButtonElement) next.focus()
            }}
          >
            {tile && <MapMarker {...tile} />}
          </button>
        )
      })}
    </div>
  )
  return zoomable || onPaint ? (
    <MapZoom width={width} height={height} editable={!!onPaint}>
      {grid}
    </MapZoom>
  ) : (
    grid
  )
}

export function MapMarker({ kind, color }: { kind: string; color?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`map-marker ${kind === 'reserved' ? 'map-reserved' : `arena-${kind}`}`}
      style={color ? ({ '--snake': color } as CSSProperties) : undefined}
    />
  )
}
