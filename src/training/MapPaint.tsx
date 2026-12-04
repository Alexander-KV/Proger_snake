import { useId, useRef, useState, type PointerEvent } from 'react'
import type { Cell } from '../matches/socket'
import { cellsBetween, type Brush } from './mapDraft'

export type MapPaintOptions = {
  reserved: Cell[]
  brush: Brush
  disabled: boolean
  onPaint: (cells: Cell[], brush: Brush) => void
}

const arrows: Partial<Record<string, Cell>> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

export default function MapPaint({
  width,
  height,
  reserved,
  brush,
  disabled,
  onPaint,
}: MapPaintOptions & { width: number; height: number }) {
  const [cursor, setCursor] = useState<Cell>([0, 0])
  const stroke = useRef<{ pointerId: number; cell: Cell }>(undefined)
  const help = useId()
  const locked = reserved.some(([x, y]) => x === cursor[0] && y === cursor[1])

  function position([x, y]: Cell) {
    return { left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` }
  }

  function locate(event: PointerEvent<HTMLDivElement>): Cell | undefined {
    const box = event.currentTarget.getBoundingClientRect()
    const x = Math.floor(((event.clientX - box.left) * width) / box.width)
    const y = Math.floor(((event.clientY - box.top) * height) / box.height)
    return x >= 0 && x < width && y >= 0 && y < height ? [x, y] : undefined
  }

  function moveCursor(cell: Cell) {
    setCursor((before) =>
      before[0] === cell[0] && before[1] === cell[1] ? before : cell,
    )
  }

  return (
    <div
      className="map-paint"
      tabIndex={disabled ? -1 : 0}
      role="group"
      aria-label="Редактирование клеток карты"
      aria-disabled={disabled}
      aria-describedby={help}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        const cell = locate(event)
        if (!cell) return
        event.currentTarget.focus({ preventScroll: true })
        moveCursor(cell)
        onPaint([cell], brush)
        if (brush === 'obstacle' || brush === 'erase') {
          event.currentTarget.setPointerCapture(event.pointerId)
          stroke.current = { pointerId: event.pointerId, cell }
        }
      }}
      onPointerMove={(event) => {
        if (disabled) return
        const cell = locate(event)
        if (!cell) return
        moveCursor(cell)
        const previous = stroke.current
        if (previous?.pointerId === event.pointerId) {
          if (previous.cell[0] === cell[0] && previous.cell[1] === cell[1])
            return
          stroke.current = { pointerId: event.pointerId, cell }
          onPaint(cellsBetween(previous.cell, cell), brush)
        }
      }}
      onLostPointerCapture={() => {
        stroke.current = undefined
      }}
      onKeyDown={(event) => {
        if (disabled) return
        const direction = arrows[event.key]
        if (direction) {
          event.preventDefault()
          moveCursor([
            Math.max(0, Math.min(width - 1, cursor[0] + direction[0])),
            Math.max(0, Math.min(height - 1, cursor[1] + direction[1])),
          ])
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onPaint([cursor], brush)
        }
      }}
    >
      <p className="sr-only" id={help}>
        Выберите клетку стрелками. Нажмите Enter или пробел, чтобы применить
        инструмент.
      </p>
      <span className="sr-only" role="status">
        Столбец {cursor[0] + 1}, строка {cursor[1] + 1}
        {locked && ', стартовая клетка'}
      </span>
      {reserved.map((cell) => (
        <span
          key={cell.join(',')}
          aria-hidden="true"
          className="arena-cell map-reserved"
          style={position(cell)}
        />
      ))}
      <span
        aria-hidden="true"
        className={`arena-cell map-cursor${locked ? ' is-locked' : ''}`}
        style={position(cursor)}
      />
    </div>
  )
}
