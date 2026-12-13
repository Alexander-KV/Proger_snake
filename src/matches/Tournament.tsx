import { useEffect, type CSSProperties } from 'react'
import { EventLayer, Lineup, Victory } from './ShowEffects'
import { useStudio } from './Studio'
import { arenaColors } from '../training/arenaColors'
import { useRef, useState } from 'react'
import MatchCountdown from './MatchCountdown'
import PreparationClock from './PreparationClock'
import { ArenaBoard, ArenaResults } from '../training/ArenaBoard'
import type { MatchLobbyData } from './socket'
import { ruleSummary } from './rules'
import './tournament.css'
import './studio.css'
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
function winners(data: MatchLobbyData) {
  if (data.status !== 'finished' || data.finish_reason) return []
  if (data.rules.championship)
    return data.standings.filter((s) => s.place === 1 && s.played > 0)
  const arena = data.arena
  return arena ? arena.snakes.filter((s) => arena.winners.includes(s.id)) : []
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
  const studio = useStudio()
  const leaders = winners(data)
  const [full, setFull] = useState(false)
  useEffect(() => {
    function sync() {
      setFull(document.fullscreenElement === panel.current)
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const arena = data.arena
  const skin = studio.settings.skin
  const skins =
    skin === 0
      ? data.snake_skins
      : skin === 1
        ? {}
        : Object.fromEntries((arena?.snakes ?? []).map((s) => [s.id, skin - 1]))
  const max = Math.max(1, ...(arena?.snakes.map((s) => s.score) ?? []))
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
    <div {...studio.props} ref={panel} data-phase={data.status}>
      {studio.drawer}
      <div className="cast-aurora" aria-hidden />
      <div className="cast-horizon" aria-hidden>
        <div />
        <div />
        <div />
      </div>
      {online &&
        leaders.length > 0 &&
        studio.settings.ceremony &&
        studio.settings.fx && (
          <div className="cast-celebration" aria-hidden>
            {Array.from({ length: 42 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: ((i * 37) % 100) + '%',
                  animationDelay: ((i * 19) % 31) / 25 + 's',
                }}
              />
            ))}
          </div>
        )}
      <header>
        <h1>
          <svg width="38" height="38" viewBox="0 0 40 40" aria-hidden>
            <path
              fill="currentColor"
              d="M2 31L9 23H27L30 19H5L17 5H39L32 13H20L17 16H39L26 31Z"
            />
            <circle cx="29" cy="9" r="2" fill="var(--night)" />
          </svg>
          Snake Arena <span>Матч #{data.id}</span>
        </h1>
        <div className="match-actions">
          {studio.button}
          <button onClick={fullscreen}>
            {full ? 'Свернуть' : 'Полный экран'}
          </button>
          <a href={`#/matches/${data.id}`}>К матчу</a>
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
          <div className="cast-field">
            <div className="cast-progress" aria-hidden>
              <i
                style={{
                  width:
                    Math.min(
                      100,
                      (100 * arena.tick) / Math.max(1, arena.tick_limit),
                    ) + '%',
                }}
              />
            </div>
            <ArenaBoard
              key={data.id + '-' + data.round_number}
              effects={
                studio.settings.fx &&
                online && (
                  <>
                    {(studio.settings.particles || studio.settings.points) && (
                      <EventLayer
                        arena={arena}
                        colors={data.snake_colors}
                        particles={studio.settings.particles}
                        points={studio.settings.points}
                      />
                    )}
                    {studio.settings.ceremony && (
                      <Victory data={data} leaders={leaders} />
                    )}
                  </>
                )
              }
              overlay={
                data.starts_at !== null ? (
                  <>
                    <Lineup data={data} />
                    <MatchCountdown
                      key={data.starts_at}
                      startsAt={data.starts_at}
                      serverTime={data.server_time}
                    />
                  </>
                ) : undefined
              }
              arena={arena}
              motionDuration={studio.settings.fx ? data.tick_duration_ms : 0}
              snakeColors={data.snake_colors}
              snakeSkins={skins}
            />
          </div>
        ) : (
          <section className="broadcast-wait">
            <h2>
              {data.finish_reason
                ? 'Недостаточно алгоритмов'
                : phases[data.status]}
            </h2>
            <Lineup data={data} />
          </section>
        )}
        <aside>
          <div className="cast-stage">
            <small>
              Раунд {data.round_number} / {data.round_schedule.length}
            </small>
            <p className="phase" key={data.status}>
              {online ? phases[data.status] : 'Нет связи'}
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
            {arena && !arena.finished && !data.finish_reason && (
              <div className="cast-scores">
                {arena.snakes.map((snake, i) => (
                  <div
                    key={snake.id}
                    style={
                      {
                        '--team': data.snake_colors[snake.id] ?? arenaColors[i],
                      } as CSSProperties
                    }
                  >
                    <span>{snake.name}</span>
                    <strong
                      key={snake.score}
                      aria-label={snake.score + ' очк.'}
                    >
                      {snake.score}
                    </strong>
                    <small>
                      {snake.alive ? 'Длина ' + snake.length : 'Выбыла'}
                      {snake.effects?.shield_ticks
                        ? ' · Щит ' + snake.effects.shield_ticks
                        : ''}
                    </small>
                    <div>
                      <i
                        style={{
                          width: (Math.max(0, snake.score) / max) * 100 + '%',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {arena?.finished && !data.finish_reason && (
            <ArenaResults arena={arena} snakeColors={data.snake_colors} />
          )}
          {data.rules.championship && <Standings data={data} />}
        </aside>
      </div>
    </div>
  )
}
