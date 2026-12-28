import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { Cell } from '../matches/socket'

export function SnakeSegment({
  cell: [x, y],
  tick,
  duration,
  className,
  color,
  segmentRef,
}: {
  cell: Cell
  tick: number
  duration: number
  className: string
  color?: string
  segmentRef?: RefObject<HTMLSpanElement | null>
}) {
  const localRef = useRef<HTMLSpanElement>(null)
  const element = segmentRef ?? localRef
  const previous = useRef({ x, y, tick })
  const animation = useRef<Animation>(null)

  useLayoutEffect(() => {
    const from = previous.current
    if (from.tick === tick && from.x === x && from.y === y) return

    previous.current = { x, y, tick }
    animation.current?.cancel()
    animation.current = null

    const distance = Math.abs(x - from.x) + Math.abs(y - from.y)
    if (
      Math.abs(tick - from.tick) !== 1 ||
      (x !== from.x && y !== from.y) ||
      distance === 0 ||
      distance > 1 ||
      duration <= 0 ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }

    // Соседний шаг начинается из подтверждённой клетки даже при раннем такте.
    animation.current =
      element.current?.animate(
        [
          {
            transform: `translate(${(from.x - x) * 100}%, ${(from.y - y) * 100}%)`,
          },
          { transform: 'translate(0, 0)' },
        ],
        { duration, easing: 'linear' },
      ) ?? null
  }, [element, x, y, tick, duration])

  useLayoutEffect(() => () => animation.current?.cancel(), [])

  return (
    <span
      ref={element}
      className={className}
      style={{
        left: `calc(${x} * 100% / var(--columns))`,
        top: `calc(${y} * 100% / var(--rows))`,
        backgroundColor: color,
      }}
    />
  )
}
