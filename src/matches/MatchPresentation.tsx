import { useEffect, useRef, useState } from 'react'
import type { Arena, Result } from '../training/api'
import PresentationBoard, { PresentationLegend } from './PresentationBoard'
import { broadcastColors } from './presentationColors'
import { matchModes } from './settings'
import {
  MatchSocket,
  type Connection,
  type PresentationData,
  type TeamLabel,
} from './socket'
import useMatchSubscription from './useMatchSubscription'
import './presentation.css'

function Clock({
  deadline,
  receivedAt,
  serverTime,
}: {
  deadline: number
  receivedAt: number
  serverTime: number
}) {
  const end = receivedAt + (deadline - serverTime) * 1000
  const [now, setNow] = useState(receivedAt)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 200)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.max(
    0,
    Math.ceil((end - Math.max(now, receivedAt)) / 1000),
  )
  return (
    <time>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </time>
  )
}

function presentationArena(data: PresentationData): Arena {
  if (data.arena) return data.arena

  const game = data.game
  const snakes =
    game?.snakes.map(({ team_id, body, alive, name, score }) => ({
      id: team_id,
      body,
      alive,
      name,
      score,
      length: body.length,
      head: alive ? (body[0] ?? null) : null,
      movement: null,
    })) ?? []
  const finished = data.status === 'finished'
  const winners = game?.winners ?? []
  const results: Result[] = finished
    ? [...snakes]
        .sort(
          (a, b) =>
            Number(winners.includes(b.id)) - Number(winners.includes(a.id)) ||
            b.score - a.score,
        )
        .map((snake, index) => ({
          ...snake,
          place: winners.includes(snake.id) ? 1 : index + 1,
        }))
    : []
  return {
    width: data.width,
    height: data.height,
    mode: data.mode,
    tick_limit: data.tick_limit,
    tick: game?.tick ?? 0,
    snakes,
    winners,
    finished,
    results,
    food: game?.food ? [{ cell: game.food, kind: 'normal' }] : [],
    poison: [],
    obstacles: [],
    powerups: [],
    water: [],
  }
}

function BroadcastContent({
  data,
  receivedAt,
  subscriptionId,
  online,
}: {
  data: PresentationData
  receivedAt: number
  subscriptionId: string
  online: boolean
}) {
  const arena = presentationArena(data)
  const series = data.championship
  const round = series?.round_number ?? 1
  const finished = data.status === 'finished'
  const running = data.status === 'running'
  const paused = data.status === 'preparing' || data.status === 'countdown'
  const latest = series?.rounds.at(-1)
  const showingRound =
    latest && !running && (finished || latest.number < round) ? latest : null
  const rows = showingRound?.results ?? arena.results
  const roundWinners = showingRound?.winners ?? arena.winners
  const winnerIds = finished && series ? series.winners : roundWinners
  const winnerNames = (finished && series ? series.standings : rows)
    .filter((team) => winnerIds.includes(team.id))
    .map((team) => team.name)
  const deadline = data.starts_at ?? data.preparation_ends_at
  const teams: (TeamLabel & { alive?: boolean; score?: number })[] = running
    ? arena.snakes
    : rows.length
      ? rows
      : data.participants
  const status = finished
    ? series
      ? 'Чемпионат завершён'
      : 'Матч завершён'
    : running
      ? 'В игре'
      : data.status === 'waiting'
        ? 'Ожидание старта'
        : round > 1
          ? 'Перерыв'
          : 'До старта'

  return (
    <>
      <div className="broadcast-meta">
        <div>
          <span>Раунд</span>
          <strong>
            {round}
            <small> / {series?.round_count ?? 1}</small>
          </strong>
        </div>
        <div>
          <span>Режим</span>
          <strong>{matchModes[data.mode].label}</strong>
        </div>
        <div className="broadcast-phase">
          <span>{!online ? 'Восстанавливаем связь' : status}</span>
          {online && deadline !== null ? (
            <Clock
              key={deadline}
              deadline={deadline}
              receivedAt={receivedAt}
              serverTime={data.server_time}
            />
          ) : running ? (
            <strong>
              {arena.tick}
              <small> / {arena.tick_limit}</small>
            </strong>
          ) : (
            <strong>
              {data.width} × {data.height}
            </strong>
          )}
        </div>
      </div>
      <div className="broadcast-layout">
        <PresentationBoard
          key={`${subscriptionId}-${round}`}
          board={arena}
          receivedAt={receivedAt}
          tickInterval={data.tick_interval_ms ?? undefined}
          animate={online && (running || finished)}
        >
          {!running && (
            <div
              className={`broadcast-cover${finished || showingRound ? ' is-result' : ''}`}
            >
              {finished || showingRound ? (
                <div className="broadcast-result" role="status">
                  <span className="broadcast-trophy" aria-hidden="true">
                    ✦
                  </span>
                  <span className="broadcast-kicker">
                    {finished && series
                      ? 'Итоги чемпионата'
                      : `Результат раунда ${showingRound?.number ?? round}`}
                  </span>
                  <strong>{winnerNames.join(' · ') || 'Победителя нет'}</strong>
                  {winnerNames.length > 0 && (
                    <span>
                      {winnerNames.length > 1
                        ? 'Разделили победу'
                        : 'Победитель'}
                    </span>
                  )}
                </div>
              ) : (
                <div className="broadcast-result">
                  <span className="broadcast-kicker">
                    {paused ? 'Подготовка' : 'Матч'}
                  </span>
                  <strong>
                    {paused ? 'Команды готовятся' : 'Ожидание старта'}
                  </strong>
                </div>
              )}
            </div>
          )}
        </PresentationBoard>
        <aside className="broadcast-hud" aria-label="Счёт и результаты">
          <section>
            <h2>
              {showingRound
                ? `Раунд ${showingRound.number} · итоги`
                : finished
                  ? 'Итоги раунда'
                  : 'Команды'}
            </h2>
            <ol className="broadcast-teams">
              {teams.map((team) => {
                const index = arena.snakes.findIndex(({ id }) => id === team.id)
                const rosterIndex = data.participants.findIndex(
                  ({ id }) => id === team.id,
                )
                const color =
                  broadcastColors[
                    (index < 0 ? Math.max(rosterIndex, 0) : index) %
                      broadcastColors.length
                  ]
                const winner = !running && roundWinners.includes(team.id)
                return (
                  <li
                    key={team.id}
                    className={winner ? 'is-winner' : undefined}
                    style={{ borderInlineStartColor: color }}
                  >
                    <span>
                      <strong>{team.name}</strong>
                      {team.alive !== undefined && (
                        <small>
                          {winner
                            ? 'Победа'
                            : team.alive
                              ? running
                                ? 'В игре'
                                : 'Выжила'
                              : 'Выбыла'}
                        </small>
                      )}
                    </span>
                    <b>{team.score ?? '—'}</b>
                  </li>
                )
              })}
            </ol>
          </section>
          {series && (
            <section>
              <h2>Общий зачёт</h2>
              <table className="broadcast-standings">
                <thead>
                  <tr>
                    <th scope="col">№</th>
                    <th scope="col">Команда</th>
                    <th scope="col">Игра</th>
                    <th scope="col">Баллы</th>
                  </tr>
                </thead>
                <tbody>
                  {series.standings.map(
                    ({ id, name, place, score, points }) => (
                      <tr
                        key={id}
                        className={
                          series.winners.includes(id) ? 'is-winner' : undefined
                        }
                      >
                        <td>{place ?? '—'}</td>
                        <th scope="row">{name}</th>
                        <td>{score}</td>
                        <td>{points}</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </section>
          )}
        </aside>
      </div>
      <PresentationLegend />
    </>
  )
}

export default function MatchPresentation({ matchId }: { matchId: number }) {
  const root = useRef<HTMLElement>(null)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [expired, setExpired] = useState(false)
  const [full, setFull] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const [socket] = useState(
    () => new MatchSocket(setConnection, () => setExpired(true), true),
  )
  const { data, error, receivedAt, subscriptionId } = useMatchSubscription(
    socket,
    { view: 'presentation', match_id: matchId },
  )

  useEffect(() => {
    socket.open()
    return () => socket.close()
  }, [socket])

  useEffect(() => {
    function syncFullscreen() {
      setFull(document.fullscreenElement === root.current)
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () =>
      document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  async function toggleFullscreen() {
    setFullscreenError(false)
    try {
      if (document.fullscreenElement === root.current)
        await document.exitFullscreen()
      else if (root.current) await root.current.requestFullscreen()
    } catch {
      setFullscreenError(true)
    }
  }

  return (
    <main ref={root} className="broadcast">
      <header className="broadcast-header">
        <h1>
          SNAKE ARENA<span>.</span>
        </h1>
        <p>
          Трансляция <span>·</span> Матч №{matchId}
        </p>
        <button
          type="button"
          className="broadcast-fullscreen"
          onClick={() => void toggleFullscreen()}
        >
          <span aria-hidden="true">⛶</span>{' '}
          {full ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим'}
        </button>
      </header>
      {fullscreenError && (
        <p className="broadcast-notice" role="status">
          Браузер не включил полноэкранный режим.
        </p>
      )}
      {expired ||
      error ||
      !data ||
      !('tick_interval_ms' in data) ||
      receivedAt === undefined ||
      !subscriptionId ? (
        <div className="broadcast-empty">
          <p role="status">
            {expired
              ? 'Для просмотра войдите в Snake Arena в этом браузере и обновите вкладку.'
              : error?.code === 'match_closed'
                ? 'Матч отменён.'
                : error
                  ? 'Этот матч недоступен для просмотра.'
                  : connection === 'offline'
                    ? 'Восстанавливаем связь…'
                    : 'Подключаемся к матчу…'}
          </p>
          {!expired && !error && connection === 'offline' && (
            <>
              <button
                type="button"
                className="broadcast-fullscreen"
                onClick={() => socket.reconnect()}
              >
                Повторить подключение
              </button>
              <p>
                Если проект недавно обновили, перезапустите SnakeArena.exe и
                снова откройте трансляцию.
              </p>
            </>
          )}
        </div>
      ) : (
        <BroadcastContent
          data={data}
          receivedAt={receivedAt}
          subscriptionId={subscriptionId}
          online={connection === 'online'}
        />
      )}
    </main>
  )
}
