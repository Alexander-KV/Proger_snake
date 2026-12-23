import AccountAvatar from '../AccountAvatar'
import type { MatchLobbyData } from './socket'

export default function LobbyTeams({
  data,
  readyTeams,
}: {
  data: MatchLobbyData
  readyTeams?: ReadonlySet<number>
}) {
  return (
    <section
      className="match-setup-panel lobby-team-panel"
      aria-labelledby="lobby-team-title"
    >
      <div className="lobby-team-heading">
        <h2 id="lobby-team-title">Команды в лобби</h2>
        <span className="lobby-team-count">
          {data.participant_count} из {data.capacity} мест занято
        </span>
      </div>
      {readyTeams && (
        <p className="lobby-team-readiness" role="status">
          Алгоритмы отправили {readyTeams.size} из {data.participant_count}{' '}
          команд.
        </p>
      )}
      {data.participants.length > 0 ? (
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
                  <div className="lobby-team-identity">
                    <AccountAvatar photo={team.photo_url} />
                    <span>
                      {team.name}
                      {team.id === data.my_team_id && (
                        <small>Ваша команда</small>
                      )}
                    </span>
                  </div>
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
      ) : (
        <p className="match-empty-roster">
          Пока ни одна команда не присоединилась.
        </p>
      )}
    </section>
  )
}
