import { lazy, Suspense, useRef, useState } from 'react'
import { presentationUrl } from '../routes'
import { ArenaBoard, ArenaResults } from '../training/ArenaBoard'
import MatchAlgorithmStats from './MatchAlgorithmStats'
import MatchArena, { MatchScores } from './MatchArena'
import MatchChampionship, { SkippedTeams } from './MatchChampionship'
import MatchControls from './MatchControls'
import MatchGuide from './MatchGuide'
import MatchSettingsSummary from './MatchSettingsSummary'
import { matchModes } from './settings'
import PreparationClock from './PreparationClock'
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
  const { data, error, retry, subscriptionId, receivedAt } =
    useMatchSubscription(socket, {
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
      | 'cancel_preparation'
      | 'cancel_countdown',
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
  if (!data || !('my_role' in data))
    return <p role="status">Загружаем состав…</p>
  if (guide && data.status !== 'waiting') setGuide(undefined)
  if (guide && data.status === 'waiting')
    return (
      <div ref={guideHeading} tabIndex={-1}>
        <MatchGuide
          section={guide}
          mode={data.rules?.mode ?? 'survival'}
          championship={!!data.championship}
          onBack={closeGuide}
        />
      </div>
    )

  const isOrganizer = data.my_role !== 'participant'
  const finished = data.status === 'finished'
  const waiting = data.status === 'waiting'
  const { tempo, championship } = data
  const roundNumber = championship?.round_number
  const tickInterval = tempo?.overloaded
    ? Math.max(tempo.target_interval_ms, tempo.actual_interval_ms ?? 0)
    : tempo?.target_interval_ms
  return (
    <div
      className={`match-lobby${data.status === 'preparing' ? ' is-preparing' : ''}`}
    >
      {data.preparation_ends_at !== null ? (
        <PreparationClock
          key={data.preparation_ends_at}
          endsAt={data.preparation_ends_at}
          serverTime={data.server_time}
          roundNumber={roundNumber}
        />
      ) : data.arena ? (
        <ArenaBoard
          key={`${subscriptionId}-${roundNumber ?? 1}`}
          arena={data.arena}
          receivedAt={receivedAt}
          tickInterval={tickInterval}
          animate={online}
        />
      ) : (
        <MatchArena
          key={subscriptionId}
          data={data}
          receivedAt={receivedAt}
          tickInterval={tickInterval}
          animate={online}
        />
      )}

      {data.status === 'preparing' && data.my_role !== 'organizer_observer' && (
        <Suspense fallback={<p role="status">Загружаем редактор…</p>}>
          <AlgorithmWorkspace
            draftKey={`snake-arena-draft-${data.my_team_id}-${data.id}`}
            match={{ data, socket, online }}
          />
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
        {data.rules && (
          <p className="match-muted">
            Режим · {matchModes[data.rules.mode].label}
          </p>
        )}
        {championship && (
          <p className="match-muted">
            Раунд {championship.round_number} из {championship.round_count}
          </p>
        )}
        {tempo && (
          <p className="match-muted match-tempo">
            Целевой интервал · {tempo.target_interval_ms} мс/такт
            {tempo.actual_interval_ms !== null && (
              <> · Фактически {Math.round(tempo.actual_interval_ms)} мс/такт</>
            )}
          </p>
        )}
        {tempo?.overloaded && !finished && !data.runner_waiting && (
          <p className="match-error" role="status">
            Сервер выполняет такты медленнее заданного темпа.
          </p>
        )}
        {data.arena ? (
          <>
            <ArenaResults
              arena={data.arena}
              versionNames={data.version_names}
              label={
                roundNumber ? `Результаты раунда ${roundNumber}` : undefined
              }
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
            <SkippedTeams teams={data.skipped} />
            <MatchAlgorithmStats
              stats={data.algorithm_stats}
              error={data.algorithm_error}
            />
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
        <MatchSettingsSummary data={data} />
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
        {isOrganizer && (
          <a
            className="match-button match-presentation-link"
            href={presentationUrl(matchId)}
            target="_blank"
            rel="noopener"
          >
            Открыть экран трансляции <span aria-hidden="true">↗</span>
          </a>
        )}
        {isOrganizer && !finished && (
          <MatchControls
            data={data}
            disabled={busy || !online}
            onStart={(minutes) =>
              void act('start_preparation', { preparation_minutes: minutes })
            }
            onCancelPreparation={() => void act('cancel_preparation')}
            onCancelCountdown={() => void act('cancel_countdown')}
            onCancelMatch={() => {
              setActionError('')
              dialog.current?.showModal()
              returnButton.current?.focus()
            }}
          />
        )}
        {!isOrganizer && waiting && (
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
      {championship && (
        <MatchChampionship
          championship={championship}
          mode={data.rules?.mode ?? 'survival'}
          finished={finished}
          preparing={data.status === 'preparing'}
        />
      )}
      {isOrganizer && !finished && (
        <dialog
          ref={dialog}
          className="auth-dialog"
          aria-labelledby="cancel-match-title"
          onCancel={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <h2 id="cancel-match-title">
            {championship ? 'Отменить чемпионат?' : 'Отменить матч?'}
          </h2>
          <p>
            {championship && 'Текущий и оставшиеся раунды будут отменены. '}
            Все команды смогут присоединиться к другому матчу.
          </p>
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
