import AccountAvatar from '../AccountAvatar'
import type { MatchLobbyData } from './socket'

export default function LobbyTeams({ data }: { data: MatchLobbyData }) {
  return (
    <section className="lobby-team-panel" aria-labelledby="lobby-team-title">
      <div className="lobby-team-heading">
        <h2 id="lobby-team-title">Команды в лобби</h2>
        <span className="lobby-team-count">
          {data.participant_count} из {data.capacity} мест занято
        </span>
      </div>
      {data.participants.length > 0 ? (
        <table className="lobby-team-table">
          <thead>
            <tr>
              <th scope="col">№</th>
              <th scope="col">Команда</th>
              <th scope="col">Как присоединилась</th>
            </tr>
          </thead>
          <tbody>
            {data.participants.map((team, index) => (
              <tr key={team.id}>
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
