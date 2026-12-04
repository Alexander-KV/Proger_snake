type Point = readonly [number, number]
type Path = readonly Point[]

export type SnakeSnapshot = {
  id: number
  head: Point | null
  body: Path
}

type SnakeMotion = {
  route: Path
  target: Path
  headStart: number
  tailStart: number
  tailEnd: number
}

type MotionFrame = {
  tick: number
  receivedAt: number
  startedAt: number
  duration: number
  tickInterval?: number
  snakes: Map<number, SnakeMotion>
}

const MAX_TRANSITION_MS = 750

function distance([x, y]: Point, [nextX, nextY]: Point) {
  return Math.abs(nextX - x) + Math.abs(nextY - y)
}

function pathLength(path: Path) {
  return path.slice(1).reduce((length, point, index) => {
    return length + distance(path[index], point)
  }, 0)
}

function pointBetween(
  [x, y]: Point,
  [nextX, nextY]: Point,
  progress: number,
): Point {
  return [x + (nextX - x) * progress, y + (nextY - y) * progress]
}

// Сохраняем вершины между головой и хвостом, чтобы тело огибало поворот.
function slicePath(path: Path, start: number, end: number): Path {
  const points: Point[] = []
  let offset = 0
  for (let index = 1; index < path.length; index++) {
    const from = path[index - 1]
    const to = path[index]
    const length = distance(from, to)
    const nextOffset = offset + length
    const enter = Math.max(start, offset)
    const leave = Math.min(end, nextOffset)

    if (length > 0 && enter <= leave) {
      if (points.length === 0)
        points.push(pointBetween(from, to, (enter - offset) / length))
      if (enter < leave)
        points.push(pointBetween(from, to, (leave - offset) / length))
    }
    if (nextOffset >= end) break
    offset = nextOffset
  }
  return points.length ? points : path.slice(0, 1)
}

function stationary(target: Path): SnakeMotion {
  const tailEnd = pathLength(target)
  return { route: target, target, headStart: 0, tailStart: tailEnd, tailEnd }
}

function tailAt(motion: SnakeMotion, progress: number) {
  return motion.tailStart + (motion.tailEnd - motion.tailStart) * progress
}

function retarget(
  previous: SnakeMotion,
  target: Path,
  progress: number,
): SnakeMotion {
  const head = target[0]
  const oldHead = previous.target[0]
  const step = distance(head, oldHead)
  const tailEnd = pathLength(target)
  if (
    step === 0 ||
    step > 1 ||
    (head[0] !== oldHead[0] && head[1] !== oldHead[1]) ||
    tailEnd > step + previous.tailEnd
  )
    return stationary(target)

  // При раннем снимке продолжаем с уже показанной позиции по подтверждённому пути.
  const headStart = step + previous.headStart * (1 - progress)
  const tailStart = step + tailAt(previous, progress)
  const priorRoute = progress === 1 ? previous.target : previous.route
  const route = slicePath(
    [head, ...priorRoute],
    0,
    Math.max(tailStart, tailEnd),
  )
  return { route, target, headStart, tailStart, tailEnd }
}

export function pathAt(motion: SnakeMotion, progress: number): Path {
  if (progress === 1 || motion.headStart === 0) return motion.target
  return slicePath(
    motion.route,
    motion.headStart * (1 - progress),
    tailAt(motion, progress),
  )
}

export function frameProgress(frame: MotionFrame, now: number) {
  return frame.duration === 0
    ? 1
    : Math.min(1, Math.max(0, (now - frame.startedAt) / frame.duration))
}

export function updateMotion(
  previous: MotionFrame | undefined,
  {
    tick,
    snakes,
    now,
    receivedAt = now,
    tickInterval,
    animate,
  }: {
    tick: number
    snakes: readonly SnakeSnapshot[]
    now: number
    receivedAt?: number
    tickInterval?: number
    animate: boolean
  },
): MotionFrame {
  if (animate && previous?.tick === tick) {
    const oldInterval = previous.tickInterval
    if (!tickInterval || !oldInterval || tickInterval === oldInterval)
      return previous

    const progress = frameProgress(previous, now)
    const duration = Math.min(
      MAX_TRANSITION_MS,
      (previous.duration * tickInterval) / oldInterval,
    )
    return {
      ...previous,
      tickInterval,
      duration,
      startedAt: now - progress * duration,
    }
  }

  const duration =
    animate && previous && tick === previous.tick + 1
      ? Math.max(
          0,
          Math.min(
            receivedAt - previous.receivedAt,
            MAX_TRANSITION_MS,
            (tickInterval ?? Infinity) * 2,
          ),
        )
      : 0
  const progress = previous ? frameProgress(previous, now) : 1
  const paths = new Map<number, SnakeMotion>()
  for (const { id, head, body } of snakes) {
    if (head === null) continue
    const target =
      body.length && distance(head, body[0]) === 0 ? body : [head, ...body]
    const prior = duration > 0 ? previous?.snakes.get(id) : undefined
    paths.set(
      id,
      prior ? retarget(prior, target, progress) : stationary(target),
    )
  }
  return {
    tick,
    receivedAt,
    startedAt: now,
    duration,
    tickInterval,
    snakes: paths,
  }
}
