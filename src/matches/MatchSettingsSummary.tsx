import { Fragment } from 'react'
import { mapObjects } from '../arena/mapSettings'
import { organizerRoles } from './settings'
import type { MatchLobbyData } from './socket'

export default function MatchSettingsSummary({
  data,
}: {
  data: MatchLobbyData
}) {
  const { board } = data
  return (
    <details className="match-saved-settings">
      <summary>Настройки матча</summary>
      <dl>
        <dt>Поле</dt>
        <dd>
          {data.width} × {data.height}
        </dd>
        <dt>Количество команд</dt>
        <dd>{data.capacity}</dd>
        <dt>Роль организатора</dt>
        <dd>{organizerRoles[data.organizer_role]}</dd>
        {data.map_name && (
          <>
            <dt>Карта</dt>
            <dd>{data.map_name}</dd>
          </>
        )}
        {board &&
          mapObjects.map((object) => {
            const count = board[object.key]
            const interval = 'refill' in object ? board[object.refill] : null
            return (
              <Fragment key={object.key}>
                <dt>{object.label}</dt>
                <dd>
                  {count === 0 ? 'Выключено' : count}
                  {count > 0 && interval !== null && (
                    <span className="match-muted">
                      {' · '}
                      {interval === 0
                        ? 'только при старте'
                        : `интервал ${interval} такт.`}
                    </span>
                  )}
                </dd>
              </Fragment>
            )
          })}
      </dl>
    </details>
  )
}
