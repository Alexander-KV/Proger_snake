import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import {
  frameProgress,
  pathAt,
  updateMotion,
  type SnakeSnapshot,
} from './snakeMotion'

const motionPreference = '(prefers-reduced-motion: reduce)'

function subscribeToMotionPreference(onChange: () => void) {
  const media = window.matchMedia(motionPreference)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function prefersReducedMotion() {
  return window.matchMedia(motionPreference).matches
}

export type SnakePlayback = {
  receivedAt?: number
  tickInterval?: number
  animate?: boolean
}

export default function SnakeLayer({
  width,
  height,
  tick,
  snakes,
  colors,
  receivedAt,
  tickInterval,
  animate = true,
}: {
  width: number
  height: number
  tick: number
  snakes: readonly (SnakeSnapshot & { effects?: { shield_ticks: number } })[]
  colors: readonly string[]
} & SnakePlayback) {
  const svg = useRef<SVGSVGElement>(null)
  const previous = useRef<ReturnType<typeof updateMotion>>(undefined)
  const reducedMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    prefersReducedMotion,
  )

  useLayoutEffect(() => {
    const layer = svg.current
    if (!layer) return

    const now = performance.now()
    const frame = updateMotion(previous.current, {
      tick,
      snakes,
      now,
      receivedAt,
      tickInterval,
      animate: animate && !reducedMotion,
    })
    previous.current = frame
    const nodes = [
      ...layer.querySelectorAll<SVGGElement>('[data-snake-id]'),
    ].map((group) => ({
      motion: frame.snakes.get(Number(group.dataset.snakeId)),
      body: group.querySelector('path'),
      head: group.querySelector('g'),
    }))

    let request = 0
    function paint(time: number) {
      const progress = frameProgress(frame, time)
      for (const { motion, body, head } of nodes) {
        if (!motion) continue
        const path = pathAt(motion, progress)
        const [x, y] = path[0]
        body?.setAttribute(
          'd',
          'M' + path.map((point) => point.join(' ')).join('L'),
        )
        head?.setAttribute('transform', `translate(${x} ${y})`)
      }
      if (progress < 1 && nodes.length) request = requestAnimationFrame(paint)
    }

    paint(now)
    return () => cancelAnimationFrame(request)
  }, [animate, receivedAt, reducedMotion, snakes, tick, tickInterval])

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`-0.5 -0.5 ${width} ${height}`}
      preserveAspectRatio="none"
      ref={svg}
    >
      {snakes.map(
        ({ id, head, effects }, index) =>
          head !== null && (
            <g key={id} data-snake-id={id} color={colors[index]}>
              <path
                fill="none"
                stroke="currentColor"
                strokeWidth="0.68"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <g>
                <circle r="0.39" fill="currentColor" />
                <circle r="0.12" fill="white" />
                {!!effects?.shield_ticks && (
                  <circle
                    r="0.38"
                    fill="none"
                    stroke="#f7e78e"
                    strokeWidth="0.07"
                  />
                )}
              </g>
            </g>
          ),
      )}
    </svg>
  )
}
