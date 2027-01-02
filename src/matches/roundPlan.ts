import { defaultConfig, snakeLimit, type PreparedMap } from '../training/api'

export type Round = {
  preparation: number | ''
  pause: number | ''
  ticks: number | ''
  interval: number
  map: PreparedMap | number
  normal: number | ''
  gold: number | ''
  randomize: boolean
  replenish: boolean
}

export function mapTitle(map: Round['map']) {
  return typeof map === 'number'
    ? 'Стандартная ' + map + ' × ' + map
    : map.name || 'Своя карта'
}

export function appleCount(map: Round['map'], kind: 'normal' | 'gold') {
  return typeof map === 'number'
    ? defaultConfig[kind]
    : map.arena.food.filter((item) => item.kind === kind).length
}

export function mapProblem(round: Round, capacity: number) {
  const { map, normal, gold } = round
  const arena = typeof map === 'number' ? null : map.arena
  if (
    typeof map === 'number'
      ? snakeLimit(map, map) < capacity
      : Math.min(
          map.arena.snakes.length,
          snakeLimit(map.arena.width, map.arena.height),
        ) < capacity
  )
    return 'На карте не хватает стартовых позиций.'
  const free = arena
    ? arena.width * arena.height -
      3 * arena.snakes.length -
      arena.obstacles.length -
      arena.water.length -
      arena.poison.length -
      arena.powerups.length
    : Number(map) ** 2 -
      3 * capacity -
      defaultConfig.obstacles -
      defaultConfig.water -
      defaultConfig.poison -
      defaultConfig.shields
  if (
    !valid(normal, 0, free) ||
    !valid(gold, 0, free) ||
    Number(normal) + Number(gold) > free
  )
    return 'Для яблок доступно ' + free + ' клеток.'
}

export function roundPayload(round: Round, index: number, common: Round) {
  const { map } = round
  const source =
    map === common.map
      ? {}
      : typeof map === 'number'
        ? { board_size: map }
        : { map_draft: map.draft }
  return {
    ...source,
    map_name: typeof map === 'number' ? undefined : map.name || 'Своя карта',
    preparation_minutes: round.preparation,
    break_before_minutes: index === 0 ? null : round.pause,
    tick_limit: round.ticks,
    interval_ms: round.interval,
    food: {
      normal: round.normal,
      gold: round.gold,
      randomize: round.randomize,
      replenish: round.replenish,
    },
  }
}

function valid(value: number | '', min: number, max: number) {
  return value !== '' && Number.isInteger(value) && value >= min && value <= max
}

export function roundProblem(round: Round, capacity: number, index: number) {
  if (
    !valid(round.preparation, 1, 120) ||
    (index > 0 && !valid(round.pause, 0, 120)) ||
    !valid(round.ticks, 1, 1000)
  )
    return 'Проверьте время подготовки, перерыв и лимит тактов.'
  return mapProblem(round, capacity)
}
