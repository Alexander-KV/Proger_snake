import { useLayoutEffect, useRef } from 'react'
import type { Cell } from '../matches/socket'

export default function ArenaVisionMask({
  origin: [x, y],
  radius,
  width,
  height,
  tick,
  duration,
}: {
  origin: Cell
  radius: number
  width: number
  height: number
  tick: number
  duration: number
}) {
  const opening = useRef<HTMLDivElement>(null)
  const previous = useRef<{
    tick: number
    width: number
    height: number
    bounds: { left: string; top: string; right: string; bottom: string }
  }>(null)
  const left = `${(Math.max(0, x - radius) / width) * 100}%`
  const top = `${(Math.max(0, y - radius) / height) * 100}%`
  const right = `${(Math.max(0, width - x - radius - 1) / width) * 100}%`
  const bottom = `${(Math.max(0, height - y - radius - 1) / height) * 100}%`

  useLayoutEffect(() => {
    const bounds = { left, top, right, bottom }
    const from = previous.current
    previous.current = { tick, width, height, bounds }

    if (
      !from ||
      Math.abs(tick - from.tick) !== 1 ||
      width !== from.width ||
      height !== from.height ||
      duration <= 0 ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }

    const animation = opening.current?.animate([from.bounds, bounds], {
      duration,
      easing: 'linear',
    })
    return () => animation?.cancel()
  }, [tick, width, height, duration, left, top, right, bottom])

  return (
    <div className="arena-vision-mask">
      <div
        ref={opening}
        className="arena-visible-area"
        style={{ left, top, right, bottom }}
      />
    </div>
  )
}
