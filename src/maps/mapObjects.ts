import type { Cell } from '../matches/socket'
import type { Arena, MapObject, Placement } from '../training/api'

export const objectNames: Record<MapObject, string> = {
  obstacle: 'Препятствие',
  water: 'Вода',
  normal: 'Обычная еда',
  gold: 'Золотая еда',
  poison: 'Яд',
  shield: 'Щит',
}

export function placements(arena: Arena): Placement[] {
  return [
    ...arena.obstacles.map((cell) => ({ cell, kind: 'obstacle' as const })),
    ...arena.water.map((cell) => ({ cell, kind: 'water' as const })),
    ...arena.food,
    ...arena.poison.map((cell) => ({ cell, kind: 'poison' as const })),
    ...arena.powerups,
  ]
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
