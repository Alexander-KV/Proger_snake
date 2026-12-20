import { useEffect, useRef, type CSSProperties } from 'react'
import type { Arena } from '../training/api'
import type { Cell, MatchLobbyData } from './socket'
import { arenaColors } from '../training/arenaColors'
import './show.css'

type LayerProps = {
  arena: Arena
  colors: Record<number, string>
  particles: boolean
  points: boolean
}

function burst(
  layer: HTMLDivElement,
  arena: Arena,
  [x, y]: Cell,
  color: string,
  label: string,
  count: number,
  delay?: number,
) {
  const node = document.createElement('div')
  node.className = 'cast-burst'
  node.style.left = ((x + 0.5) * 100) / arena.width + '%'
  node.style.top = ((y + 0.5) * 100) / arena.height + '%'
  node.style.color = color
  const wait = delay ?? 0
  if (delay !== undefined) node.dataset.shatter = ''
  node.style.animationDelay = wait + 'ms'
  if (label) {
    const badge = document.createElement('b')
    badge.textContent = label
    badge.style.setProperty('--x', ((x + 0.5) * 100) / arena.width + 'cqw')
    badge.style.setProperty('--y', ((y + 0.5) * 100) / arena.height + 'cqh')
    node.append(badge)
  }
  for (let j = 0; j < count; j++) {
    const spark = document.createElement('i')
    spark.style.rotate = (360 * j) / count + 17 + 'deg'
    spark.style.setProperty('--reach', 1.25 + (j % 3) * 0.52 + 'em')
    node.append(spark)
  }
  layer.append(node)
  node.addEventListener('animationend', (e) => {
    if (e.target === node) node.remove()
  })
  // Удаление при отмене анимаций системными настройками.
  window.setTimeout(() => node.remove(), 1200 + wait)
}

export function EventLayer({ arena, colors, particles, points }: LayerProps) {
  const layer = useRef<HTMLDivElement>(null)
  const prior = useRef(arena)
  useEffect(() => {
    const before = prior.current
    prior.current = arena
    const el = layer.current
    if (
      !el ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      arena.tick !== before.tick + 1
    )
      return
    arena.snakes.forEach((s, index) => {
      const prev = before.snakes.find((a) => a.id === s.id)
      if (!prev?.alive || !prev.head) return
      const tint = colors[s.id] ?? arenaColors[index] ?? '#fff'
      if (!s.alive) {
        if (particles) {
          const stride = Math.max(1, Math.ceil(prev.body.length / 10))
          prev.body.forEach((cell, i) => {
            if (i % stride === 0)
              burst(
                el,
                arena,
                cell,
                tint,
                '',
                i === 0 ? 12 : 4,
                Math.floor(i / stride) * 35,
              )
          })
        }
        return
      }
      const head = s.head
      if (!head) return
      const same = ([x, y]: Cell) => x === head[0] && y === head[1]
      const food = before.food.find((f) => same(f.cell))
      const shield = before.powerups.some((p) => same(p.cell))
      const poison = before.poison.some(same)
      const change = s.score - prev.score
      if (!change && !food && !shield && !poison) return
      const color = shield
        ? '#39ffe1'
        : poison
          ? '#dd83ff'
          : food?.kind === 'gold'
            ? '#ffd253'
            : tint
      const label = change
        ? (change > 0 ? '+' : '') + change
        : shield
          ? 'Щит'
          : poison
            ? 'Яд'
            : ''
      burst(el, arena, head, color, points ? label : '', particles ? 10 : 0)
    })
  }, [arena, colors, particles, points])
  return <div className="cast-events" ref={layer} aria-hidden />
}

export function Lineup({ data }: { data: MatchLobbyData }) {
  const teams =
    data.status === 'countdown' && data.arena
      ? data.arena.snakes
      : data.participants
  return (
    <div className="cast-lineup">
      {teams.map((team, i) => (
        <div
          key={team.id}
          style={
            {
              '--team':
                data.snake_colors[team.id] ?? arenaColors[i] ?? 'var(--light)',
              '--order': i,
            } as CSSProperties
          }
        >
          <small>0{i + 1}</small>
          <strong>{team.name}</strong>
        </div>
      ))}
    </div>
  )
}

export function Victory({
  data,
  leaders,
}: {
  data: MatchLobbyData
  leaders: { name: string }[]
}) {
  if (!leaders.length) return null
  return (
    <div className="cast-victory">
      <svg viewBox="0 0 100 94" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          d="M24 16H7Q7 49 39 49M76 16H93Q93 49 61 49M50 53V79M30 84H70"
        />
        <path fill="currentColor" d="M21 6H79Q77 62 50 62Q23 62 21 6" />
        <path
          fill="var(--panel)"
          d="M50 16L54 25L65 26L57 33L59 44L50 38L41 44L43 33L35 26L46 25Z"
        />
      </svg>
      <span>
        {data.rules.championship
          ? leaders.length > 1
            ? 'Чемпионы'
            : 'Чемпион'
          : leaders.length > 1
            ? 'Победители'
            : 'Победитель'}
      </span>
      <strong>{leaders.map((t) => t.name).join(' · ')}</strong>
    </div>
  )
}
