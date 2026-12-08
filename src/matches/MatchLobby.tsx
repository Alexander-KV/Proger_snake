import { lazy, Suspense, useRef, useState } from 'react'
import { ArenaResults } from '../training/ArenaBoard'
import MatchArena, { MatchScores } from './MatchArena'
import MatchRoundArena from './MatchRoundArena'
import MatchControls from './MatchControls'
import MatchGuide from './MatchGuide'
import MatchLatency from './MatchLatency'
import PreparationClock from './PreparationClock'
import SnakeSkinMenu from './SnakeSkinMenu'
import { MatchError, MatchSocket } from './socket'
import useMatchSubscription from './useMatchSubscription'
import '../training/training.css'

const AlgorithmWorkspace = lazy(() => import('../training/AlgorithmWorkspace'))

export default function MatchLobby({
  socket,
  online,
  matchId,
  onBack,
}: {
  socket: MatchSocket
  online: boolean
  matchId: number
  onBack: () => void
}) {
  const { data, error, retry } = useMatchSubscription(socket, {
    view: 'lobby',
    match_id: matchId,
  })
  const [guide, setGuide] = useState<'rules' | 'docs'>()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const returnButton = useRef<HTMLButtonElement>(null)
  const guideButton = useRef<'rules' | 'docs'>('rules')
  const rulesButton = useRef<HTMLButtonElement>(null)
  const docsButton = useRef<HTMLButtonElement>(null)
  const guideHeading = useRef<HTMLDivElement>(null)

  function closeGuide() {
    setGuide(undefined)
    requestAnimationFrame(() => {
      const button = (
        guideButton.current === 'rules' ? rulesButton : docsButton
      ).current
      if (button) button.focus()
      else document.getElementById('match-field-title')?.focus()
    })
  }

  async function act(
    action:
      | 'close_match'
      | 'leave_match'
      | 'start_preparation'
      | 'start_match_early'
      | 'cancel_preparation'
      | 'cancel_countdown'
      | 'select_skin',
    payload: object = {},
  ) {
    setBusy(true)
    setActionError('')
    try {
      await socket.send(action, { match_id: matchId, ...payload })
      if (action === 'close_match' || action === 'leave_match') {
        dialog.current?.close()
        onBack()
      }
    } catch (error) {
      if (error instanceof MatchError) setActionError(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (error)
    return (
      <>
        <p role="alert" className="match-error">
          {error.message}
        </p>
        <div className="match-actions">
          {error.code === 'unavailable' && (
            <button className="match-button" onClick={retry} disabled={!online}>
              Повторить
            </button>
          )}
          <button className="match-button" onClick={onBack}>
            ← К матчам
          </button>
        </div>
      </>
    )
  if (!data || !('participants' in data))
    return <p role="status">Загружаем состав…</p>
  if (guide && data.status !== 'waiting') setGuide(undefined)
  if (guide && data.status === 'waiting')
    return (
      <div ref={guideHeading} tabIndex={-1}>
        <MatchGuide section={guide} onBack={closeGuide} />
      </div>
    )

  const isOrganizer = data.my_role === 'organizer'
  const isParticipant = data.my_role === 'participant'
  const finished = data.status === 'finished'
  const waiting = data.status === 'waiting'
  const myColor = data.snake_colors[data.my_team_id]
  const tick = data.arena?.tick ?? data.game?.tick
  const latency = data.status === 'running' && tick !== undefined && (
    <MatchLatency
      socket={socket}
      online={online}
      tick={tick}
      tickDuration={data.tick_duration_ms}
      runnerWaiting={data.runner_waiting}
    />
  )
  return (
    <div
      className={`match-lobby${data.status === 'preparing' ? ' is-preparing' : ''}`}
    >
      {data.preparation_ends_at !== null ? (
        <PreparationClock
          key={data.preparation_ends_at}
          endsAt={data.preparation_ends_at}
          serverTime={data.server_time}
        />
      ) : data.arena ? (
        <MatchRoundArena data={data} arena={data.arena} status={latency} />
      ) : (
        <MatchArena data={data} status={latency} />
      )}

      {data.status === 'preparing' && isParticipant && myColor && (
        <SnakeSkinMenu
          color={myColor}
          skin={data.snake_skins[data.my_team_id]}
          disabled={busy || !online}
          onSelect={(skin) => void act('select_skin', { skin })}
        />
      )}
      {data.status === 'preparing' && isParticipant && (
        <Suspense fallback={<p role="status">Загружаем редактор…</p>}>
          <AlgorithmWorkspace data={data} socket={socket} online={online} />
        </Suspense>
      )}

      <section className="match-roster" aria-labelledby="match-roster-title">
        <div className="match-roster-heading">
          <h2 id="match-roster-title">Команды</h2>
          <span>
            {data.participant_count} / {data.capacity}
          </span>
        </div>
        <p className="match-muted">Организатор · {data.organizer.name}</p>
        {data.arena ? (
          <>
            <ArenaResults
              arena={data.arena}
              versionNames={data.version_names}
              snakeColors={data.snake_colors}
            />
            {data.runner_waiting && (
              <p className="match-error" role="status">
                Исполнитель Python недоступен. Матч продолжится после
                восстановления.
              </p>
            )}
            {data.finish_reason === 'not_enough_algorithms' && (
              <p className="match-muted">
                Для матча нужны алгоритмы хотя бы двух команд.
              </p>
            )}
            {data.skipped.length > 0 && (
              <ul
                className="match-team-list"
                aria-label="Команды без алгоритма"
              >
                {data.skipped.map((team) => (
                  <li key={team.id}>
                    <span>{team.name}</span>
                    <span>Алгоритм не отправлен</span>
                  </li>
                ))}
              </ul>
            )}
            {data.algorithm_error && (
              <p className="match-error" role="alert">
                Такт {data.algorithm_error.tick}
                {data.algorithm_error.line
                  ? ` · строка ${data.algorithm_error.line}`
                  : ''}{' '}
                · {data.algorithm_error.message}
              </p>
            )}
          </>
        ) : data.game ? (
          <MatchScores
            game={data.game}
            finished={finished}
            organizerId={data.organizer.id}
          />
        ) : data.participants.length ? (
          <ul className="match-team-list">
            {data.participants.map((team) => (
              <li key={team.id}>
                <span>{team.name}</span>
                {data.organizer.id === team.id && (
                  <span className="match-muted">Организатор</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="match-empty-roster">Пока никто не присоединился.</p>
        )}
        {waiting && (
          <div className="match-resources">
            <h3>Перед началом</h3>
            <button
              ref={rulesButton}
              className="match-link"
              onClick={() => {
                guideButton.current = 'rules'
                setGuide('rules')
                requestAnimationFrame(() => guideHeading.current?.focus())
              }}
            >
              Правила игры
            </button>
            <button
              ref={docsButton}
              className="match-link"
              onClick={() => {
                guideButton.current = 'docs'
                setGuide('docs')
                requestAnimationFrame(() => guideHeading.current?.focus())
              }}
            >
              Документация
            </button>
          </div>
        )}
        {actionError && (
          <p className="match-error" role="alert">
            {actionError}
          </p>
        )}
        {isOrganizer && !finished && (
          <MatchControls
            data={data}
            disabled={busy || !online}
            onStart={(minutes) =>
              void act('start_preparation', { preparation_minutes: minutes })
            }
            onStartEarly={() => void act('start_match_early')}
            onCancelPreparation={() => void act('cancel_preparation')}
            onCancelCountdown={() => void act('cancel_countdown')}
            onCancelMatch={() => {
              setActionError('')
              dialog.current?.showModal()
              returnButton.current?.focus()
            }}
          />
        )}
        {isParticipant && waiting && (
          <button
            className="match-button"
            type="button"
            disabled={busy || !online}
            onClick={() => void act('leave_match')}
          >
            {busy ? 'Выходим…' : 'Покинуть матч'}
          </button>
        )}
        {finished && (
          <button className="match-button" onClick={onBack}>
            К матчам
          </button>
        )}
      </section>
      {isOrganizer && !finished && (
        <dialog
          ref={dialog}
          className="auth-dialog"
          aria-labelledby="cancel-match-title"
          onCancel={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <h2 id="cancel-match-title">Отменить матч?</h2>
          <p>Все команды смогут присоединиться к другому матчу.</p>
          {actionError && (
            <p className="match-error" role="alert">
              {actionError}
            </p>
          )}
          <div className="match-actions">
            <button
              className="match-button"
              disabled={busy || !online}
              onClick={() => void act('close_match')}
            >
              {busy ? 'Отменяем…' : 'Отменить матч'}
            </button>
            <button
              className="match-button is-primary"
              ref={returnButton}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Вернуться
            </button>
          </div>
        </dialog>
      )}
    </div>
  )
}
