import { useLayoutEffect, useRef } from 'react'
import type { Cell } from '../matches/socket'

function translate(x: number, y: number) {
  return `${x * 100}% ${y * 100}%`
}

export function SnakeSegment({
  cell: [x, y],
  tick,
  duration,
  className,
  color,
}: {
  cell: Cell
  tick: number
  duration: number
  className: string
  color?: string
}) {
  const element = useRef<HTMLSpanElement>(null)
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
          { translate: translate(from.x, from.y) },
          { translate: translate(x, y) },
        ],
        { duration, easing: 'linear' },
      ) ?? null
  }, [x, y, tick, duration])

  useLayoutEffect(() => () => animation.current?.cancel(), [])

  return (
    <span
      ref={element}
      className={className}
      style={{ translate: translate(x, y), backgroundColor: color }}
    />
  )
}
