import type { Cell } from '../matches/socket'
import type { Arena, ObjectKind, PlacedObject, PreparedMap } from './api'

export type Brush = ObjectKind | 'erase'

export function arenaObjects(
  arena: Pick<Arena, 'water' | 'obstacles' | 'food' | 'poison' | 'powerups'>,
): PlacedObject[] {
  return [
    ...arena.water.map((cell) => ({ cell, kind: 'water' as const })),
    ...arena.obstacles.map((cell) => ({ cell, kind: 'obstacle' as const })),
    ...arena.food,
    ...arena.poison.map((cell) => ({ cell, kind: 'poison' as const })),
    ...arena.powerups,
  ]
}

export function paintCells(
  map: PreparedMap,
  cells: Cell[],
  brush: Brush,
): PreparedMap {
  const reserved = new Set(map.reserved.map((cell) => cell.join(',')))
  const objects = new Map(
    (map.draft.objects ?? arenaObjects(map.arena)).map((item) => [
      item.cell.join(','),
      item,
    ]),
  )
  let changed = false
  for (const cell of cells) {
    const [x, y] = cell
    const key = cell.join(',')
    if (
      reserved.has(key) ||
      x < 0 ||
      y < 0 ||
      x >= map.arena.width ||
      y >= map.arena.height
    )
      continue
    if (brush === 'erase') {
      changed = objects.delete(key) || changed
    } else if (objects.get(key)?.kind !== brush) {
      objects.set(key, { cell, kind: brush })
      changed = true
    }
  }
  return changed
    ? {
        ...map,
        id: null,
        draft: { ...map.draft, cleared: false, objects: [...objects.values()] },
      }
    : map
}

export function cellsBetween(from: Cell, to: Cell): Cell[] {
  const [targetX, targetY] = to
  let [x, y] = from
  const dx = Math.abs(targetX - x)
  const dy = -Math.abs(targetY - y)
  const sx = x < targetX ? 1 : -1
  const sy = y < targetY ? 1 : -1
  let error = dx + dy
  const cells: Cell[] = []
  while (true) {
    cells.push([x, y])
    if (x === targetX && y === targetY) return cells
    const doubled = 2 * error
    if (doubled >= dy) {
      error += dy
      x += sx
    }
    if (doubled <= dx) {
      error += dx
      y += sy
    }
  }
}
