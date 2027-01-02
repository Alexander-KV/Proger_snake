import { matchTitle } from './title'
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { EventLayer, Lineup, Victory } from './ShowEffects'
import { useStudio } from './Studio'
import { arenaColor } from '../training/arenaColors'
import { useRef, useState } from 'react'
import MatchCountdown, { CountdownPausedNotice } from './MatchCountdown'
import RoundReplayControls from './RoundReplayControls'
import PreparationClock from './PreparationClock'
import { ArenaBoard, ArenaResults } from '../training/ArenaBoard'
import type { MatchLobbyData, RoundResult } from './socket'
import { tickDuration, scoringTitle } from './rules'
import useMatchPlayback from './useMatchPlayback'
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
export function Standings({
  data,
  lobby = false,
}: {
  data: MatchLobbyData
  lobby?: boolean
}) {
  const final = data.status === 'finished'
  const leaders = data.standings.filter(
    (row) => row.place === 1 && row.played > 0,
  )
  return (
    <section className={lobby ? 'cup-table match-standings' : 'cup-table'}>
      <h2>{final ? 'Итоги чемпионата' : 'Общий зачёт'}</h2>
      <p>
        {scoringTitle(
          data.rules.scoring ?? 'points',
          data.rules.win_weight ?? 70,
        )}
      </p>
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
              {lobby && <th scope="col">Место</th>}
              <th scope="col">Команда</th>
              <th scope="col">Победы</th>
              <th scope="col">Счёт</th>
              <th scope="col">
                {data.rules.scoring === 'combined' ? 'Рейтинг' : 'Баллы'}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.standings.map((row) => (
              <tr
                key={row.id}
                className={
                  lobby && row.id === data.my_team_id
                    ? 'is-own-team'
                    : undefined
                }
              >
                {lobby && <td>{row.place}</td>}
                <th scope="row">
                  {!lobby && `${row.place}. `}
                  {row.name}
                </th>
                <td>
                  {row.wins} / {row.played}
                </td>
                <td>{row.score}</td>
                <td>
                  <strong key={row.points}>{row.rating ?? row.points}</strong>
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
  if (data.status !== 'finished') return []
  if (data.rules.championship)
    return data.standings.filter((s) => s.place === 1 && s.played > 0)
  if (data.finish_reason) return []
  const arena = data.arena
  return arena ? arena.snakes.filter((s) => arena.winners.includes(s.id)) : []
}

function recordedRounds(data: MatchLobbyData) {
  const rounds = data.arena?.finished
    ? [...data.round_results, { ...data, number: data.round_number }]
    : data.round_results
  return rounds.filter(
    (round) =>
      round.arena?.finished &&
      round.first_replay_tick !== null &&
      round.arena.tick > round.first_replay_tick,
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
  const [replay, setReplay] = useState<RoundResult | null>(null)
  const studio = useStudio()
  const leaders = replay ? [] : winners(data)
  const rounds = recordedRounds(data)
  const lastReplay = rounds.at(-1)
  const [full, setFull] = useState(false)
  useEffect(() => {
    function sync() {
      setFull(document.fullscreenElement === panel.current)
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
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
    <div
      {...studio.props}
      ref={panel}
      data-phase={replay ? 'replay' : data.status}
    >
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
          Snake Arena <span>{matchTitle(data)}</span>
        </h1>
        <div className="match-actions">
          {replay ? (
            <button
              type="button"
              className="cast-replay-toggle"
              onClick={() => setReplay(null)}
            >
              {data.status === 'finished' || data.status === 'break'
                ? 'К итогам'
                : 'К эфиру'}
            </button>
          ) : (
            lastReplay && (
              <button
                type="button"
                className="cast-replay-toggle"
                onClick={() => setReplay(lastReplay)}
              >
                Повтор матча
              </button>
            )
          )}
          {studio.button}
          <button onClick={fullscreen}>
            {full ? 'Свернуть' : 'Полный экран'}
          </button>
          <a href={`#/matches/${data.id}`}>К матчу</a>
        </div>
      </header>
      {error && <p role="alert">Для полного экрана нажмите F11.</p>}
      {!replay && (!online || data.runner_waiting) && (
        <p className="arena-notice" role="status">
          {online
            ? 'Ожидаем исполнителя алгоритмов…'
            : 'Восстанавливаем подключение…'}
        </p>
      )}
      {!replay &&
        data.status === 'countdown' &&
        data.countdown_remaining_seconds != null && (
          <CountdownPausedNotice remaining={data.countdown_remaining_seconds} />
        )}
      <BroadcastRound
        key={replay ? `replay-${replay.number}` : `live-${data.round_number}`}
        data={data}
        replay={replay}
        online={online}
        settings={studio.settings}
        leaders={leaders}
        roundPicker={
          replay &&
          rounds.length > 1 &&
          rounds.some((round) => round.number === replay.number) ? (
            <label className="cast-round-picker">
              Раунд повтора
              <select
                value={replay.number}
                onChange={(event) => {
                  const next = rounds.find(
                    (round) => round.number === Number(event.target.value),
                  )
                  if (next) setReplay(next)
                }}
              >
                {rounds.map((round) => (
                  <option key={round.number} value={round.number}>
                    Раунд {round.number}
                  </option>
                ))}
              </select>
            </label>
          ) : null
        }
      />
    </div>
  )
}

function BroadcastRound({
  data: live,
  replay,
  online,
  settings,
  leaders,
  roundPicker,
}: {
  data: MatchLobbyData
  replay: RoundResult | null
  online: boolean
  settings: ReturnType<typeof useStudio>['settings']
  leaders: ReturnType<typeof winners>
  roundPicker: ReactNode
}) {
  const data = replay
    ? {
        ...live,
        ...replay,
        round_number: replay.number,
        status: 'finished' as const,
        starts_at: null,
        tick_duration_ms: tickDuration(live.rules, replay.arena?.tick ?? 0),
      }
    : live
  const playback = useMatchPlayback(data, replay !== null)
  const arena = playback.starting ? null : playback.arena
  const lastTick = replay?.arena?.tick
  const firstTick = replay?.first_replay_tick ?? 0
  const skins =
    settings.skin === 0
      ? data.snake_skins
      : settings.skin === 1
        ? {}
        : Object.fromEntries(
            (arena?.snakes ?? []).map((s) => [s.id, settings.skin - 1]),
          )
  const max = Math.max(1, ...(arena?.snakes.map((s) => s.score) ?? []))
  const phaseLabel =
    data.break_remaining_seconds != null
      ? 'Перерыв на паузе'
      : phases[data.status]
  const deadline = replay
    ? null
    : (data.preparation_ends_at ?? data.break_ends_at)
  return (
    <div className="broadcast-grid">
      {arena && !data.finish_reason ? (
        <div className="cast-field">
          <div className="cast-progress" aria-hidden>
            <i
              style={{
                width:
                  Math.min(
                    100,
                    (100 * (arena.tick - firstTick)) /
                      Math.max(1, (lastTick ?? arena.tick_limit) - firstTick),
                  ) + '%',
              }}
            />
          </div>
          <ArenaBoard
            zoomable={false}
            key={data.id + '-' + data.round_number}
            effects={
              settings.fx &&
              (replay || online) && (
                <>
                  {(settings.particles || settings.points) && (
                    <EventLayer
                      arena={arena}
                      colors={data.snake_colors}
                      particles={settings.particles}
                      points={settings.points}
                    />
                  )}
                  {!replay && settings.ceremony && (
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
            lastTick={lastTick}
            motionDuration={settings.fx ? playback.duration : 0}
            snakeColors={data.snake_colors}
            snakeSkins={skins}
            controls={
              replay &&
              playback.available &&
              data.arena &&
              data.first_replay_tick !== null ? (
                <div className="cast-replay-controls">
                  <RoundReplayControls
                    firstTick={data.first_replay_tick}
                    finalArena={data.arena}
                    playback={playback}
                  />
                </div>
              ) : null
            }
          />
        </div>
      ) : (
        <section className="broadcast-wait">
          <h2>
            {playback.starting
              ? 'Загружаем повтор…'
              : data.finish_reason
                ? 'Недостаточно алгоритмов'
                : phaseLabel}
          </h2>
          {!playback.starting && <Lineup data={data} />}
        </section>
      )}
      <aside>
        <div className="cast-stage">
          <small>
            Раунд {data.round_number} / {data.round_schedule.length}
          </small>
          <p className="phase" key={data.status}>
            {replay ? 'Повтор' : online ? phaseLabel : 'Нет связи'}
          </p>
          {roundPicker}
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
                      '--team': data.snake_colors[snake.id] ?? arenaColor(i),
                    } as CSSProperties
                  }
                >
                  <span>{snake.name}</span>
                  <strong key={snake.score} aria-label={snake.score + ' очк.'}>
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
        {!replay && data.rules.championship && <Standings data={data} />}
      </aside>
    </div>
  )
}
