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
  presentation = false,
  receivedAt,
  tickInterval,
  animate = true,
}: {
  width: number
  height: number
  tick: number
  snakes: readonly (SnakeSnapshot & { effects?: { shield_ticks: number } })[]
  colors: readonly string[]
  presentation?: boolean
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
      bodies: group.querySelectorAll('[data-snake-body]'),
      head: group.querySelector('g'),
    }))

    let request = 0
    function paint(time: number) {
      const progress = frameProgress(frame, time)
      for (const { motion, bodies, head } of nodes) {
        if (!motion) continue
        const path = pathAt(motion, progress)
        const [x, y] = path[0]
        const line = 'M' + path.map((point) => point.join(' ')).join('L')
        for (const body of bodies) body.setAttribute('d', line)
        const neck = path.find(([nextX, nextY]) => x !== nextX || y !== nextY)
        const rotation =
          presentation && neck
            ? (Math.atan2(y - neck[1], x - neck[0]) * 180) / Math.PI
            : 0
        head?.setAttribute(
          'transform',
          `translate(${x} ${y}) rotate(${rotation})`,
        )
      }
      if (progress < 1 && nodes.length) request = requestAnimationFrame(paint)
    }

    paint(now)
    return () => cancelAnimationFrame(request)
  }, [
    animate,
    presentation,
    receivedAt,
    reducedMotion,
    snakes,
    tick,
    tickInterval,
  ])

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
              {presentation && (
                <path data-snake-body className="broadcast-snake-edge" />
              )}
              <path
                data-snake-body
                className={presentation ? 'broadcast-snake-body' : undefined}
                fill="none"
                stroke="currentColor"
                strokeWidth="0.68"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <g>
                {presentation ? (
                  <>
                    <rect
                      x="-.36"
                      y="-.385"
                      width=".78"
                      height=".77"
                      rx=".29"
                      fill="currentColor"
                    />
                    <path
                      d="M-.17 -.25 Q.05 -.34 .23 -.24"
                      fill="none"
                      stroke="#fff"
                      strokeOpacity=".35"
                      strokeWidth=".055"
                      strokeLinecap="round"
                    />
                    <circle cx=".18" cy="-.17" r=".075" fill="#121921" />
                    <circle cx=".18" cy=".17" r=".075" fill="#121921" />
                  </>
                ) : (
                  <>
                    <circle r="0.39" fill="currentColor" />
                    <circle r="0.12" fill="white" />
                  </>
                )}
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
