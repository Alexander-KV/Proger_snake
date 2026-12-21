import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { ArenaResults } from '../training/ArenaBoard'
import MatchArena, { MatchScores } from './MatchArena'
import MatchRoundArena from './MatchRoundArena'
import MatchControls from './MatchControls'
import NextRoundSettings from './NextRoundSettings'
import MatchGuide from './MatchGuide'
import MatchInvitation from './MatchInvitation'
import { Broadcast, Standings } from './Tournament'
import { ruleSummary, tickDuration } from './rules'
import AlgorithmWarning from '../training/AlgorithmWarning'
import MatchLatency from './MatchLatency'
import MatchStatistics from './MatchStatistics'
import PreparationClock, { PausedPreparationClock } from './PreparationClock'
import SnakeSkinMenu from './SnakeSkinMenu'
import { MatchError, MatchSocket, type MatchLobbyData } from './socket'
import { controllerLabels, defaultControllerTypes } from './controllerTypes'
import useMatchSubscription from './useMatchSubscription'
import useMatchPlayback from './useMatchPlayback'
import '../training/training.css'

const AlgorithmWorkspace = lazy(() => import('../training/AlgorithmWorkspace'))

type LobbyProps = {
  socket: MatchSocket
  online: boolean
  screen: boolean
  matchId: number
  canJoinByInvite: boolean
  onBack: () => void
}

export default function MatchLobby({
  renderHeader,
  ...props
}: LobbyProps & { renderHeader: (data?: MatchLobbyData) => ReactNode }) {
  const subscription = useMatchSubscription(props.socket, {
    view: 'lobby',
    match_id: props.matchId,
  })
  const { data } = subscription
  if (props.screen && data && 'my_role' in data)
    return <Broadcast data={data} online={props.online} />
  return (
    <>
      {renderHeader(data && 'my_role' in data ? data : undefined)}
      <MatchLobbyContent
        key={data && 'round_number' in data ? data.round_number : 1}
        {...props}
        subscription={subscription}
      />
    </>
  )
}

function MatchLobbyContent({
  socket,
  online,
  matchId,
  canJoinByInvite,
  onBack,
  subscription: { data, error, retry },
}: LobbyProps & { subscription: ReturnType<typeof useMatchSubscription> }) {
  const playback = useMatchPlayback(
    data && 'participants' in data ? data : undefined,
  )
  const [guide, setGuide] = useState<'rules' | 'docs'>()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [archivedNumber, setArchivedNumber] = useState<number>()
  const [tab, setTab] = useState<'lobby' | 'history' | 'map' | 'statistics'>(
    'lobby',
  )
  const lobbyTabList = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const earlyStartDialog = useRef<HTMLDialogElement>(null)
  const earlyStartReturn = useRef<HTMLButtonElement>(null)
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
      else document.getElementById('match-roster-title')?.focus()
    })
  }

  async function act(
    action:
      | 'join_match'
      | 'close_match'
      | 'leave_match'
      | 'start_preparation'
      | 'start_match_early'
      | 'pause_preparation'
      | 'resume_preparation'
      | 'cancel_countdown'
      | 'select_skin'
      | 'next_round'
      | 'finish_match'
      | 'update_round_settings',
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
      if (action === 'finish_match') dialog.current?.close()
      return true
    } catch (error) {
      if (error instanceof MatchError) setActionError(error.message)
      return false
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
    return (
      <p role="status" data-screen-pending>
        Загружаем состав…
      </p>
    )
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
  const onBreak = data.status === 'break'
  const completedRounds =
    (onBreak || finished) && (data.arena || data.game)
      ? [...data.round_results, { ...data, number: data.round_number }]
      : data.round_results
  const archived =
    completedRounds.find((result) => result.number === archivedNumber) ??
    completedRounds.at(-1)
  const organizerPreparing = isOrganizer && data.status === 'preparing'
  const paused = data.status === 'preparation_paused'
  const readyTeams = new Set(data.ready_team_ids)
  const showReadiness =
    isOrganizer &&
    (organizerPreparing || paused) &&
    data.ready_team_ids !== undefined
  const allowedControllers =
    data.allowed_controller_types ?? defaultControllerTypes
  const setup = waiting || paused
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
  const participantPreparing = isParticipant && data.status === 'preparing'
  const separateHistory = archived !== undefined && !participantPreparing
  const canEditMap = isOrganizer && (onBreak || organizerPreparing || paused)
  const lobbyTabs = (
    [
      ['lobby', 'Матч', true],
      ['history', 'История раундов', separateHistory],
      ['map', 'Настроить карту', canEditMap],
      [
        'statistics',
        'Статистика',
        isParticipant && !participantPreparing && !waiting,
      ],
    ] as const
  ).filter(([, , available]) => available)
  const activeTab = lobbyTabs.some(([id]) => id === tab) ? tab : 'lobby'
  const deadline = data.break_ends_at ?? data.preparation_ends_at

  function returnToLobby() {
    setTab('lobby')
    lobbyTabList.current?.querySelector('button')?.focus()
  }
  const history = archived && (
    <>
      <label>
        <span>Сыгранный раунд </span>
        <select
          value={archived.number}
          onChange={(event) =>
            setArchivedNumber(Number(event.target.value) || undefined)
          }
        >
          {completedRounds.map(({ number }) => (
            <option key={number} value={number}>
              Раунд {number}
            </option>
          ))}
        </select>
      </label>
      <ArchivedRound
        key={archived.number}
        data={{
          ...data,
          ...archived,
          round_number: archived.number,
          status: 'finished',
          round_started_at: null,
        }}
      />
    </>
  )
  const roster = (
    <section
      className={
        organizerPreparing
          ? 'match-roster match-preparation-overview'
          : 'match-roster'
      }
      aria-labelledby="match-roster-title"
    >
      <div
        className={
          setup || organizerPreparing || participantPreparing
            ? 'match-setup-panel'
            : undefined
        }
      >
        <div className="match-roster-heading">
          <h2 id="match-roster-title" tabIndex={-1}>
            {finished || onBreak ? 'Результаты раунда' : 'Команды'}
          </h2>
          {!finished && (
            <span>
              {data.participant_count} / {data.capacity}
            </span>
          )}
        </div>
        {(waiting || organizerPreparing || paused) && (
          <p className="match-muted">
            Способы управления ·{' '}
            {allowedControllers
              .map((kind) => controllerLabels[kind])
              .join(', ')}
          </p>
        )}
        {showReadiness && (
          <p className="match-muted" role="status">
            Алгоритмы отправили {readyTeams.size} из {data.participant_count}{' '}
            команд.
          </p>
        )}
        {playback.arena ? (
          <>
            <ArenaResults
              arena={playback.arena}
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
          <ul className="match-team-list match-participant-list">
            {data.participants.map((team) => (
              <li key={team.id}>
                <span>
                  {team.name}
                  {waiting && team.invited && (
                    <span className="match-muted"> (приглашён)</span>
                  )}
                </span>
                {data.organizer.id === team.id && (
                  <span className="match-muted">Организатор</span>
                )}
                {showReadiness && (
                  <span
                    className={
                      readyTeams.has(team.id)
                        ? 'algorithm-selected'
                        : 'match-muted'
                    }
                  >
                    {readyTeams.has(team.id)
                      ? 'Алгоритм принят'
                      : 'Ждём алгоритм'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="match-empty-roster">Пока никто не присоединился.</p>
        )}
      </div>
      {actionError && (
        <p className="match-error" role="alert">
          {actionError}
        </p>
      )}
      {isOrganizer && onBreak && (
        <section className="match-controls">
          <h3>Управление перерывом</h3>
          <div className="match-actions">
            <button
              className="match-button"
              disabled={busy || !online}
              onClick={() => {
                dialog.current?.showModal()
                returnButton.current?.focus()
              }}
            >
              Завершить матч
            </button>
            <button
              className="match-button is-primary"
              disabled={busy || !online}
              onClick={() => void act('next_round')}
            >
              Следующий раунд
            </button>
          </div>
          <p className="match-muted">
            По окончании перерыва начнётся доработка алгоритмов.
          </p>
        </section>
      )}
      {isOrganizer && !finished && !onBreak && (
        <MatchControls
          data={data}
          disabled={busy || !online}
          onStart={() => void act('start_preparation')}
          onStartEarly={() => {
            earlyStartDialog.current?.showModal()
            earlyStartReturn.current?.focus()
          }}
          onPausePreparation={() => void act('pause_preparation')}
          onResumePreparation={() => void act('resume_preparation')}
          onCancelCountdown={() => void act('cancel_countdown')}
          onCancelMatch={() => {
            setActionError('')
            dialog.current?.showModal()
            returnButton.current?.focus()
          }}
        />
      )}
      {canJoinByInvite && !isParticipant && waiting && (
        <button
          className="match-button is-primary"
          disabled={busy || !online || data.participant_count >= data.capacity}
          onClick={() => void act('join_match', { invited: true })}
        >
          {busy
            ? 'Подключаемся…'
            : data.participant_count >= data.capacity
              ? 'Все места заняты'
              : 'Присоединиться'}
        </button>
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
      {waiting && (
        <section
          className="match-resources match-setup-panel"
          aria-labelledby="match-resources-title"
        >
          <h3 id="match-resources-title">Справка</h3>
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
        </section>
      )}
      {finished && (
        <button className="match-button match-results-back" onClick={onBack}>
          К матчам
        </button>
      )}
    </section>
  )
  return (
    <div
      className={`match-lobby${data.status === 'preparing' ? ' is-preparing' : ''}${finished ? ' is-finished' : ''}${setup ? ' is-setup' : ''}`}
    >
      {paused && (
        <PausedPreparationClock
          remaining={data.preparation_remaining_seconds ?? 0}
        />
      )}
      {deadline !== null && (
        <PreparationClock
          key={deadline}
          endsAt={deadline}
          serverTime={data.server_time}
          isBreak={onBreak}
        />
      )}
      <div className="tournament-bar">
        <span>{ruleSummary(data.rules)}</span>
        <a
          className="match-link"
          href={`#/matches/${data.id}?screen`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Трансляция ↗
        </a>
      </div>
      {data.rules.championship && <Standings data={data} />}
      {data.status === 'running' && (
        <AlgorithmWarning
          sample={data.algorithm_sample}
          duration={
            data.algorithm_sample
              ? tickDuration(data.rules, data.algorithm_sample.tick - 1)
              : data.tick_duration_ms
          }
        />
      )}
      <p className="match-round-progress">
        Раунд {data.round_number} из {data.round_schedule.length}
        {onBreak && ` · далее раунд ${data.round_number + 1}`}
      </p>
      {lobbyTabs.length > 1 && (
        <div
          className="preparation-tabs match-round-section"
          role="tablist"
          aria-label="Разделы матча"
          ref={lobbyTabList}
        >
          {lobbyTabs.map(([id, label], index) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`match-${id}-tab`}
              aria-controls={`match-${id}-panel`}
              aria-selected={activeTab === id}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(event) => {
                const last = lobbyTabs.length - 1
                const navigation = {
                  ArrowLeft: index === 0 ? last : index - 1,
                  ArrowRight: index === last ? 0 : index + 1,
                  Home: 0,
                  End: last,
                }
                const nextIndex =
                  navigation[event.key as keyof typeof navigation]
                if (nextIndex === undefined) return
                event.preventDefault()
                setTab(lobbyTabs[nextIndex][0])
                const buttons = lobbyTabList.current?.querySelectorAll('button')
                buttons?.[nextIndex]?.focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {canEditMap && (
        <section
          className="match-setup-panel match-round-section"
          id="match-map-panel"
          role="tabpanel"
          aria-labelledby="match-map-tab"
          hidden={activeTab !== 'map'}
        >
          {activeTab === 'map' && (
            <>
              {actionError && (
                <p className="match-error" role="alert">
                  {actionError}
                </p>
              )}
              <NextRoundSettings
                key={onBreak ? 'break' : 'preparation'}
                data={data}
                disabled={busy || !online}
                onCancel={returnToLobby}
                onSave={async (settings) => {
                  if (await act('update_round_settings', settings))
                    returnToLobby()
                }}
              />
            </>
          )}
        </section>
      )}
      {separateHistory && (
        <section
          className="match-setup-panel match-round-section"
          id="match-history-panel"
          role="tabpanel"
          aria-labelledby="match-history-tab"
          hidden={activeTab !== 'history'}
        >
          {activeTab === 'history' && history}
        </section>
      )}
      {isParticipant && !participantPreparing && !waiting && (
        <section
          className="match-setup-panel match-round-section"
          id="match-statistics-panel"
          role="tabpanel"
          aria-labelledby="match-statistics-tab"
          hidden={activeTab !== 'statistics'}
        >
          {activeTab === 'statistics' && <MatchStatistics data={data} />}
        </section>
      )}
      <div
        className="match-round-section match-lobby-panel"
        id="match-lobby-panel"
        role={lobbyTabs.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={lobbyTabs.length > 1 ? 'match-lobby-tab' : undefined}
        hidden={activeTab !== 'lobby'}
      >
        {setup ? (
          <div className="match-setup-column">
            <section
              className="match-setup-panel match-setup-details"
              aria-labelledby="match-setup-title"
            >
              <h2 id="match-setup-title">Настройки матча</h2>
              <dl className="match-setting-summary">
                <div>
                  <dt>Размер карты</dt>
                  <dd>
                    {data.board_size} × {data.board_height ?? data.board_size}
                  </dd>
                </div>
                <div>
                  <dt>Время на написание алгоритмов</dt>
                  <dd>{data.preparation_minutes} мин.</dd>
                </div>
                <div>
                  <dt>Лимит тиков</dt>
                  <dd>{data.tick_limit}</dd>
                </div>
              </dl>
            </section>
            {isOrganizer && waiting && <MatchInvitation matchId={matchId} />}
          </div>
        ) : data.preparation_ends_at !== null ? null : playback.arena ? (
          <MatchRoundArena
            data={onBreak ? { ...data, status: 'finished' } : data}
            arena={playback.arena}
            status={latency}
            playback={playback}
          />
        ) : (
          <MatchArena data={data} status={latency} />
        )}

        {participantPreparing ? (
          <Suspense fallback={<p role="status">Загружаем редактор…</p>}>
            <AlgorithmWorkspace
              data={data}
              teamId={data.my_team_id}
              socket={socket}
              online={online}
              roundHistory={history ?? <p>Сыгранных раундов пока нет.</p>}
              statistics={<MatchStatistics data={data} />}
              matchDetails={
                <>
                  <section
                    className="match-setup-panel"
                    aria-labelledby="preparation-settings-title"
                  >
                    <h2 id="preparation-settings-title">Параметры матча</h2>
                    <dl className="match-setting-summary">
                      <div>
                        <dt>Размер карты</dt>
                        <dd>
                          {data.board_size} ×{' '}
                          {data.board_height ?? data.board_size}
                        </dd>
                      </div>
                      <div>
                        <dt>Время на написание алгоритмов</dt>
                        <dd>{data.preparation_minutes} мин.</dd>
                      </div>
                      <div>
                        <dt>Лимит тиков</dt>
                        <dd>{data.tick_limit}</dd>
                      </div>
                    </dl>
                  </section>
                  {roster}
                  {myColor && (
                    <SnakeSkinMenu
                      color={myColor}
                      skin={data.snake_skins[data.my_team_id]}
                      disabled={busy || !online}
                      onSelect={(skin) => void act('select_skin', { skin })}
                    />
                  )}
                </>
              }
            />
          </Suspense>
        ) : (
          roster
        )}
        {organizerPreparing && (
          <dialog
            ref={earlyStartDialog}
            className="auth-dialog match-early-start-dialog"
            aria-labelledby="early-start-title"
            aria-describedby="early-start-warning"
          >
            <h2 id="early-start-title">Начать игру досрочно?</h2>
            <p id="early-start-warning">
              Подготовка завершится сразу. Команды без отправленного алгоритма
              пропустят раунд. Раунд состоится, если алгоритмы отправили хотя бы
              две команды.
            </p>
            {showReadiness && (
              <p
                className={
                  readyTeams.size < data.minimum_players
                    ? 'match-error'
                    : 'match-muted'
                }
              >
                Сейчас готово команд: {readyTeams.size} из{' '}
                {data.participant_count}.
                {readyTeams.size < data.minimum_players &&
                  ' При досрочном запуске раунд закончится без игры.'}
              </p>
            )}
            <div className="match-actions">
              <button
                type="button"
                className="match-button"
                disabled={busy || !online}
                onClick={() => {
                  earlyStartDialog.current?.close()
                  void act('start_match_early')
                }}
              >
                Начать игру досрочно
              </button>
              <button
                type="button"
                className="match-button is-primary"
                ref={earlyStartReturn}
                onClick={() => earlyStartDialog.current?.close()}
              >
                Вернуться
              </button>
            </div>
          </dialog>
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
              {onBreak ? 'Завершить матч?' : 'Отменить матч?'}
            </h2>
            <p>
              {onBreak
                ? 'Результаты сыгранных раундов сохранятся.'
                : 'Все команды смогут присоединиться к другому матчу.'}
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
                onClick={() =>
                  void act(onBreak ? 'finish_match' : 'close_match')
                }
              >
                {onBreak ? 'Завершить матч' : 'Отменить матч'}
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
    </div>
  )
}

function ArchivedRound({ data }: { data: MatchLobbyData }) {
  const playback = useMatchPlayback(data)
  if (data.finish_reason === 'not_enough_algorithms') {
    return <p>Раунд пропущен. Для игры нужны алгоритмы хотя бы двух команд.</p>
  }
  if (!playback.arena) {
    if (!data.game) return null
    return (
      <>
        <div className="match-lobby match-archived-round">
          <MatchArena data={data} />
          <MatchScores
            game={data.game}
            finished
            organizerId={data.organizer.id}
          />
        </div>
        <p className="match-muted">Кадры повтора не сохранены.</p>
      </>
    )
  }
  return (
    <div className="match-lobby match-archived-round">
      <MatchRoundArena
        data={data}
        arena={playback.arena}
        status={null}
        playback={playback}
      />
      <ArenaResults arena={playback.arena} snakeColors={data.snake_colors} />
      {!playback.available && (
        <p className="match-muted">Кадры повтора не сохранены.</p>
      )}
    </div>
  )
}
