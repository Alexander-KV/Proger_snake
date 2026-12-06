import { RoundResults } from '../training/ArenaBoard'
import MatchAlgorithmStats from './MatchAlgorithmStats'
import { championshipScoring, type MatchMode } from './settings'
import type { ChampionshipData, TeamLabel } from './socket'

export function SkippedTeams({ teams }: { teams: TeamLabel[] }) {
  if (!teams.length) return null
  return (
    <ul className="match-team-list" aria-label="Команды без алгоритма">
      {teams.map((team) => (
        <li key={team.id}>
          <span>{team.name}</span>
          <span>Алгоритм не отправлен</span>
        </li>
      ))}
    </ul>
  )
}

export default function MatchChampionship({
  championship,
  mode,
  finished,
  preparing,
}: {
  championship: ChampionshipData
  mode: MatchMode
  finished: boolean
  preparing: boolean
}) {
  const { rounds, standings, winners } = championship
  const champions = standings.filter((team) => winners.includes(team.id))
  const latestRound = preparing ? rounds.at(-1)?.number : undefined

  return (
    <section
      className="match-championship"
      aria-labelledby="championship-title"
    >
      <h2 id="championship-title">Общий зачёт чемпионата</h2>
      {finished && (
        <p className="match-result" role="status">
          {champions.length === 0
            ? 'Чемпионат завершён без победителя.'
            : `${champions.length > 1 ? 'Победители чемпионата' : 'Победитель чемпионата'} · ${champions.map((team) => team.name).join(', ')}`}
        </p>
      )}
      <p className="match-muted">{championshipScoring}</p>
      {standings.length > 0 && (
        <div className="match-table-wrap">
          <table
            className="match-table match-results-table"
            aria-label="Общий зачёт"
          >
            <thead>
              <tr>
                <th scope="col">Место</th>
                <th scope="col">Команда</th>
                <th scope="col">Турнирные очки</th>
                <th scope="col">Игровой счёт</th>
                <th scope="col">Победы</th>
                <th scope="col">Выбывания</th>
                <th scope="col">Пропуски</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row) => (
                <tr key={row.id}>
                  <td>{row.place ?? '—'}</td>
                  <th scope="row">{row.name}</th>
                  <td>{row.points}</td>
                  <td>{row.score}</td>
                  <td>{row.wins}</td>
                  <td>{row.eliminations}</td>
                  <td>{row.skipped}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rounds.length > 0 && (
        <section
          className="match-round-history"
          aria-labelledby="round-history-title"
        >
          <h3 id="round-history-title">История раундов</h3>
          {rounds.map((round) => (
            <details key={round.number} open={round.number === latestRound}>
              <summary>Раунд {round.number}</summary>
              <RoundResults
                mode={mode}
                winners={round.winners}
                results={round.results}
                versionNames={round.version_names}
                label={`Результаты раунда ${round.number}`}
              />
              {round.finish_reason === 'not_enough_algorithms' && (
                <p className="match-muted">
                  Для раунда нужны алгоритмы хотя бы двух команд.
                </p>
              )}
              <SkippedTeams teams={round.skipped} />
              <MatchAlgorithmStats
                stats={round.algorithm_stats}
                error={round.algorithm_error}
              />
            </details>
          ))}
        </section>
      )}
    </section>
  )
}
