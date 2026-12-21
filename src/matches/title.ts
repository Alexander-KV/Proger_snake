import type { MatchSummary } from './socket'

export const MATCH_NAME_LIMIT = 80

export function matchTitle({ id, name }: Pick<MatchSummary, 'id' | 'name'>) {
  return name || `Матч #${id}`
}
