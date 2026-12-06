import { defaultTickLimit, type mapObjects } from '../arena/mapSettings'
import {
  defaultMatchBoard,
  type MatchBoardConfig,
  type MatchMode,
} from '../matches/settings'
import type { Cell } from '../matches/socket'

export type Bot = 'random' | 'hunter' | 'pathfinding' | 'survival'
export const botNames: Record<Bot, string> = {
  random: 'Random Bot',
  hunter: 'Food Hunter',
  pathfinding: 'Pathfinding Bot',
  survival: 'Survival Bot',
}

export type Config = MatchBoardConfig & {
  snake_count: number
  tick_limit: number
}

export const defaultConfig: Config = {
  ...defaultMatchBoard,
  width: 16,
  height: 12,
  snake_count: 2,
  tick_limit: defaultTickLimit,
}

export type Result = {
  id: number
  name: string
  score: number
  length: number
  alive: boolean
  place: number
}

export type Arena = {
  width: number
  height: number
  mode: MatchMode
  tick: number
  tick_limit: number
  snakes: (Omit<Result, 'place'> & {
    body: Cell[]
    head: Cell | null
    effects?: { shield_ticks: number }
    movement: { progress: number; in_water: boolean; slowed: boolean } | null
  })[]
  obstacles: Cell[]
  water: Cell[]
  food: { cell: Cell; kind: 'normal' | 'gold' }[]
  poison: Cell[]
  powerups: { cell: Cell; kind: 'shield' }[]
  winners: number[]
  finished: boolean
  results: Result[]
}

export type AlgorithmIssue = {
  message: string
  code: string
  line: number | null
  tick?: number
}

export type Validation = { ok: boolean; error: AlgorithmIssue | null }
export type ObjectKind = (typeof mapObjects)[number]['marker']
export type PlacedObject = { cell: Cell; kind: ObjectKind }
export type Draft = {
  config: Config
  seed: number
  cleared: boolean
  objects?: PlacedObject[] | null
}
export type PreparedMap = {
  id: number | null
  name: string | null
  draft: Draft
  arena: Arena
  bots?: Bot[] | null
  reserved: Cell[]
}
export type MapOption = { id: number; name: string }
export type Run = { id: string; arena: Arena; error: AlgorithmIssue | null }

export async function trainingRequest<T>(
  path: string,
  options: { method?: string; body?: object; acceptConflict?: boolean } = {},
): Promise<T> {
  const response = await fetch('/api/training' + path, {
    method: options.method,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  if (response.status === 204) return undefined as T
  const data = (await response.json().catch(() => null)) as {
    detail?: unknown
  } | null
  if (!response.ok && !(options.acceptConflict && response.status === 409)) {
    const detail = data?.detail
    throw new Error(
      typeof detail === 'string'
        ? detail
        : response.status === 422
          ? 'Проверьте настройки поля и размер исходного кода.'
          : 'Не удалось выполнить запрос. Попробуйте ещё раз.',
    )
  }
  return data as T
}
