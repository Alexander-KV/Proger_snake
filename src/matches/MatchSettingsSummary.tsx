import { Fragment } from 'react'
import { mapObjects } from '../arena/mapSettings'
import { matchModes, organizerRoles, speedProfiles } from './settings'
import type { MatchLobbyData } from './socket'

export default function MatchSettingsSummary({
  data,
}: {
  data: MatchLobbyData
}) {
  const { board, rules, championship } = data
  const interval = rules?.tick_interval_ms ?? data.tempo?.target_interval_ms
  const accelerating =
    rules?.speed_profile === 'accelerating' &&
    rules.tick_interval_ms !== undefined
  return (
    <details className="match-saved-settings">
      <summary>Настройки матча</summary>
      <dl>
        <dt>Режим</dt>
        <dd>{rules ? matchModes[rules.mode].label : 'Прежние правила'}</dd>
        {rules && (
          <>
            <dt>Лимит тактов</dt>
            <dd>{rules.tick_limit}</dd>
            <dt>Профиль скорости</dt>
            <dd>{speedProfiles[rules.speed_profile]}</dd>
          </>
        )}
        {interval !== undefined && (
          <>
            <dt>{accelerating ? 'Начальный интервал' : 'Интервал такта'}</dt>
            <dd>{interval} мс</dd>
          </>
        )}
        {accelerating && (
          <>
            <dt>Минимальный интервал</dt>
            <dd>{rules.min_tick_interval_ms} мс</dd>
            <dt>Период ускорения</dt>
            <dd>{rules.acceleration_period_ticks} такт.</dd>
          </>
        )}
        {championship && (
          <>
            <dt>Количество раундов</dt>
            <dd>{championship.round_count}</dd>
            <dt>Подготовка между раундами</dt>
            <dd>{championship.inter_round_minutes} мин.</dd>
          </>
        )}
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
      {rules && (
        <p className="match-muted">{matchModes[rules.mode].description}</p>
      )}
    </details>
  )
}
