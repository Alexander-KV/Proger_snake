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
export function ruleSummary(r: MatchRules) {
  const mode = r.mode === 'survival' ? 'Survival' : 'Score Attack'
  const tempo = r.accelerating
    ? `${r.interval_ms} → ${r.minimum_ms} мс, шаг каждые ${r.period} такт.`
    : `${r.interval_ms} мс за такт`
  return [r.championship ? 'Чемпионат' : 'Матч', mode, tempo].join(' · ')
}
