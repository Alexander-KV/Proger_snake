import type { MatchRules } from './socket'
export const intervals = [1000, 750, 500, 300, 250]

export function tickDuration(r: MatchRules, tick: number) {
  if (!r.accelerating) return r.interval_ms
  const index =
    intervals.indexOf(r.interval_ms) + Math.floor(Math.max(0, tick) / r.period)
  return intervals[Math.min(index, intervals.indexOf(r.minimum_ms))]
}

export const defaultRules: MatchRules = {
  championship: false,
  mode: 'survival',
  interval_ms: 250,
  accelerating: false,
  minimum_ms: 250,
  period: 30,
}

export const scoringLabels = {
  points: 'Турнирные баллы',
  wins: 'Количество побед',
  score: 'Игровые очки',
  combined: 'Комбинированный рейтинг',
  separate: 'Без общего зачёта',
}
export type Scoring = keyof typeof scoringLabels
export function scoringTitle(scoring: Scoring, weight: number) {
  return scoring === 'combined'
    ? 'Победы ' + weight + '% · игровые очки ' + (100 - weight) + '%'
    : scoringLabels[scoring]
}
