import {
  defaultObjectCounts,
  defaultTickLimit,
  type ObjectCounts,
} from '../arena/mapSettings'

export type MatchBoardConfig = ObjectCounts & {
  width: number
  height: number
  normal_refill_ticks: number
  gold_refill_ticks: number
}

export const defaultMatchBoard: MatchBoardConfig = {
  ...defaultObjectCounts,
  width: 24,
  height: 24,
  normal_refill_ticks: 1,
  gold_refill_ticks: 1,
}

export const maxFoodRefillTicks = 300

export const matchModes = {
  survival: {
    label: 'Survival — выживание',
    description:
      'Последняя выжившая змейка побеждает. Если погибли все, победителя нет. При лимите тактов сравниваются очки выживших. Равенство наибольших очков означает ничью.',
  },
  score_attack: {
    label: 'Score Attack — по очкам',
    description:
      'Раунд идёт до лимита тактов или гибели всех змеек. Побеждает команда с наибольшим счётом. Очки сохраняются после гибели. Если лидеры набрали поровну, объявляется ничья.',
  },
}

export type MatchMode = keyof typeof matchModes

export const speedProfiles = {
  constant: 'Постоянный',
  accelerating: 'С ускорением',
}

export type MatchRules = {
  mode: MatchMode
  speed_profile: keyof typeof speedProfiles
  tick_limit: number
}

export const championshipRounds = { min: 1, max: 5 }
export const preparationMinutes = { min: 1, max: 120 }

export type ChampionshipRules = {
  round_count: number
  inter_round_minutes: number
}

export const championshipScoring =
  'Победители раунда получают 3 турнирных очка, остальные сыгравшие — 1. За пропуск или несостоявшийся раунд начисляется 0. При равенстве турнирных очков учитывается суммарный счёт в игре. Если совпали оба показателя, команды делят место и титул при победе.'

export const tickIntervals = [1000, 750, 500, 300] as const
export const accelerationPeriod = { min: 1, max: 1000 }

export type MatchTiming = {
  tick_interval_ms: number
  min_tick_interval_ms: number
  acceleration_period_ticks: number
}

export const defaultMatchRules: MatchRules & MatchTiming & ChampionshipRules = {
  mode: 'survival',
  speed_profile: 'constant',
  tick_limit: defaultTickLimit,
  tick_interval_ms: 500,
  min_tick_interval_ms: 300,
  acceleration_period_ticks: 30,
  round_count: 1,
  inter_round_minutes: 5,
}

export const organizerRoles = {
  organizer_observer: 'Организатор-наблюдатель',
  organizer_player: 'Организатор и игрок',
}
