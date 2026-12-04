import { defaultObjectCounts, type ObjectCounts } from '../arena/mapSettings'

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

export const organizerRoles = {
  organizer_observer: 'Организатор-наблюдатель',
  organizer_player: 'Организатор и игрок',
}
