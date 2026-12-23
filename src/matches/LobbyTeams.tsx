import { useId } from 'react'
import AccountAvatar from '../AccountAvatar'
import type { MatchLobbyData } from './socket'

export default function LobbyTeams({
  data,
  readyTeams,
  compact = false,
}: {
  data: MatchLobbyData
  readyTeams?: ReadonlySet<number>
  compact?: boolean
}) {
  const heading = useId()

  return (
    <section
      className="match-setup-panel lobby-team-panel"
      aria-labelledby={heading}
    >
      <div className="lobby-team-heading">
        <h2 id={heading}>{compact ? 'Команды' : 'Команды в лобби'}</h2>
        <span className="lobby-team-count">
          {compact
            ? `${data.participant_count} / ${data.capacity}`
            : `${data.participant_count} из ${data.capacity} мест занято`}
        </span>
      </div>
      {readyTeams && (
        <p className="lobby-team-readiness" role="status">
          Алгоритмы отправили {readyTeams.size} из {data.participant_count}{' '}
          команд.
        </p>
      )}
      {data.participants.length === 0 ? (
        <p className="match-empty-roster">
          Пока ни одна команда не присоединилась.
        </p>
      ) : compact ? (
        <ol
          className="lobby-team-compact"
          role="list"
          aria-labelledby={heading}
          tabIndex={data.participants.length > 5 ? 0 : undefined}
        >
          {data.participants.map((team, index) => (
            <li
              key={team.id}
              className={
                team.id === data.my_team_id ? 'is-own-team' : undefined
              }
            >
              <span className="lobby-team-number">
                {String(index + 1).padStart(2, '0')}
              </span>
              <TeamIdentity team={team} own={team.id === data.my_team_id} />
            </li>
          ))}
        </ol>
      ) : (
        <table className="lobby-team-table">
          <thead>
            <tr>
              <th scope="col">№</th>
              <th scope="col">Команда</th>
              <th scope="col">Как присоединилась</th>
              {readyTeams && <th scope="col">Состояние</th>}
            </tr>
          </thead>
          <tbody>
            {data.participants.map((team, index) => (
              <tr
                key={team.id}
                className={
                  team.id === data.my_team_id ? 'is-own-team' : undefined
                }
              >
                <td>{index + 1}</td>
                <th scope="row">
                  <TeamIdentity team={team} own={team.id === data.my_team_id} />
                </th>
                <td>{team.invited ? 'По приглашению' : 'Из списка матчей'}</td>
                {readyTeams && (
                  <td>
                    {readyTeams.has(team.id) ? (
                      <span className="algorithm-selected">
                        Алгоритм принят
                      </span>
                    ) : (
                      'Ждём алгоритм'
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function TeamIdentity({
  team,
  own,
}: {
  team: MatchLobbyData['participants'][number]
  own: boolean
}) {
  return (
    <div className="lobby-team-identity">
      <AccountAvatar photo={team.photo_url} />
      <span>
        {team.name}
        {own && <small>Ваша команда</small>}
      </span>
    </div>
  )
}
