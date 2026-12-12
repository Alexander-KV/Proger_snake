import { useRef, useState } from 'react'
import MatchCountdown from './MatchCountdown'
import PreparationClock from './PreparationClock'
import { ArenaBoard, ArenaResults } from '../training/ArenaBoard'
import type { MatchLobbyData } from './socket'
import { ruleSummary } from './rules'
import './tournament.css'
const phases = {
  waiting: 'Сбор команд',
  preparing: 'Подготовка',
  preparation_paused: 'Подготовка приостановлена',
  countdown: 'Старт раунда',
  running: 'В эфире',
  break: 'Перерыв',
  finished: 'Итоги',
}
export function Standings({ data }: { data: MatchLobbyData }) {
  const final = data.status === 'finished'
  const leaders = data.standings.filter(
    (row) => row.place === 1 && row.played > 0,
  )
  return (
    <section className="cup-table">
      <h2>{final ? 'Итоги чемпионата' : 'Общий зачёт'}</h2>
      {final && (
        <p className="cup-title">
          {leaders.length
            ? `${leaders.length === 1 ? 'Чемпион' : 'Чемпионы'} · ${leaders.map((row) => row.name).join(', ')}`
            : 'Нет сыгранных раундов'}
        </p>
      )}
      {data.standings.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Команда</th>
              <th>Игры</th>
              <th>Счёт</th>
              <th>Очки</th>
            </tr>
          </thead>
          <tbody>
            {data.standings.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {row.place}. {row.name}
                </th>
                <td>{row.played}</td>
                <td>{row.score}</td>
                <td>
                  <strong key={row.points}>{row.points}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Ждём команды</p>
      )}
    </section>
  )
}
export function Broadcast({
  data,
  online,
}: {
  data: MatchLobbyData
  online: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  const arena = data.arena
  const deadline = data.preparation_ends_at ?? data.break_ends_at
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await panel.current?.requestFullscreen()
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <div className="arena-broadcast" ref={panel}>
      <header>
        <h1>
          Snake Arena <span>· Матч #{data.id}</span>
        </h1>
        <div className="match-actions">
          <button className="match-link" onClick={fullscreen}>
            Полный экран
          </button>
          <a className="match-link" href={`#/matches/${data.id}`}>
            К матчу
          </a>
        </div>
      </header>
      {error && <p role="alert">Для полного экрана нажмите F11.</p>}
      {(!online || data.runner_waiting) && (
        <p className="arena-notice" role="status">
          {online
            ? 'Ожидаем исполнителя алгоритмов…'
            : 'Восстанавливаем подключение…'}
        </p>
      )}
      <div className="broadcast-grid">
        {arena && !data.finish_reason ? (
          <ArenaBoard
            overlay={
              data.starts_at !== null ? (
                <MatchCountdown
                  key={data.starts_at}
                  startsAt={data.starts_at}
                  serverTime={data.server_time}
                />
              ) : undefined
            }
            arena={arena}
            motionDuration={data.tick_duration_ms}
            snakeColors={data.snake_colors}
            snakeSkins={data.snake_skins}
          />
        ) : (
          <section className="broadcast-wait">
            <h2>
              {data.finish_reason
                ? 'Недостаточно алгоритмов'
                : phases[data.status]}
            </h2>
            {data.participants.map((team) => (
              <p key={team.id}>{team.name}</p>
            ))}
          </section>
        )}
        <aside>
          <p className="phase" key={data.status}>
            {phases[data.status]} · {data.round_number}/
            {data.round_schedule.length}
          </p>
          <p>{ruleSummary(data.rules)}</p>
          {deadline !== null && (
            <PreparationClock
              key={deadline}
              endsAt={deadline}
              serverTime={data.server_time}
              isBreak={data.status === 'break'}
            />
          )}
          {arena && !data.finish_reason && (
            <ArenaResults arena={arena} snakeColors={data.snake_colors} />
          )}
          {data.rules.championship && <Standings data={data} />}
        </aside>
      </div>
    </div>
  )
}
