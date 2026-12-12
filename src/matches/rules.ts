import type { MatchRules } from './socket'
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
