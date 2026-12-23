import AccountAvatar from '../AccountAvatar'
import type { Result } from '../training/api'

export default function ArchivedRoundResults({
  results,
  winners,
  photos,
}: {
  results: Result[]
  winners: number[]
  photos?: ReadonlyMap<number, string | undefined>
}) {
  const leaders = results.filter(({ id }) => winners.includes(id))
  const winner = leaders.length === 1 ? leaders[0] : undefined

  return (
    <section className="match-history-results" aria-label="Результаты раунда">
      <h2 className="match-history-results-title">Результаты раунда</h2>
      <div className="round-result-summary">
        <p className="round-result-label">
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 4h10v6a5 5 0 0 1-10 0V4Zm0 2H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 3v5m-4 0h8" />
          </svg>
          {winner ? 'Победитель' : leaders.length ? 'Ничья' : 'Победителя нет'}
        </p>
        {leaders.length > 0 && (
          <p className="round-result-names">
            {leaders.map(({ name }) => name).join(', ')}
          </p>
        )}
        {winner && (
          <p className="round-result-score">
            <strong>{winner.score}</strong> <span>очк.</span>
          </p>
        )}
      </div>
      <RoundTeamTable results={results} photos={photos} />
    </section>
  )
}

export function RoundTeamTable({
  results,
  photos,
  snakeColors,
  live = false,
  training = false,
}: {
  results: (Result & { status?: string })[]
  photos?: ReadonlyMap<number, string | undefined>
  snakeColors?: ReadonlyMap<number, string>
  live?: boolean
  training?: boolean
}) {
  if (!results.length) return null
  return (
    <div
      className="round-results-scroll"
      role="region"
      aria-label={
        live ? 'Таблица текущего такта' : 'Таблица результатов раунда'
      }
      tabIndex={results.length > 5 ? 0 : undefined}
    >
      <table
        className="match-table"
        aria-label={live ? 'Текущие очки' : 'Итоговые очки'}
      >
        <thead>
          <tr>
            <th scope="col" aria-label={live ? 'Номер' : 'Место'}>
              №
            </th>
            <th scope="col">{training ? 'Змейка' : 'Команда'}</th>
            <th scope="col">Очки</th>
            <th scope="col">Длина</th>
            <th scope="col">Статус</th>
          </tr>
        </thead>
        <tbody>
          {results.map((row) => (
            <tr key={row.id}>
              <td>{row.place}</td>
              <th scope="row">
                <div className="round-result-team">
                  {snakeColors ? (
                    <span
                      className="match-team-color"
                      aria-hidden="true"
                      style={{ backgroundColor: snakeColors.get(row.id) }}
                    />
                  ) : (
                    photos && <AccountAvatar photo={photos.get(row.id)} />
                  )}
                  <span title={row.name}>{row.name}</span>
                </div>
              </th>
              <td>{row.score}</td>
              <td>{row.length}</td>
              <td data-survival={row.alive ? 'alive' : 'dead'}>
                {row.status ??
                  (row.alive ? (live ? 'Жива' : 'Выжила') : 'Погибла')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
