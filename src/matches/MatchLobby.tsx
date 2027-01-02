import { scoringTitle } from './rules'
import { CountdownPausedNotice } from './MatchCountdown'
import ArchivedRoundResults, { RoundTeamTable } from './ArchivedRoundResults'
import ModalDialog from '../components/ModalDialog'
import { closeModal } from '../components/modalMotion'
import { useToast } from '../components/useToast'
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import MatchArena from './MatchArena'
import MatchRoundArena from './MatchRoundArena'
import MatchControls from './MatchControls'
import TournamentControls from './TournamentControls'
import NextRoundSettings from './NextRoundSettings'
import MatchGuide from './MatchGuide'
import MatchInvitation from './MatchInvitation'
import BroadcastLink from './BroadcastLink'
import LobbyTeams from './LobbyTeams'
import MatchStatus, { MatchRoleLabel } from './MatchStatus'
import { Broadcast, Standings } from './Tournament'
import { tickDuration } from './rules'
import { matchTitle } from './title'
import AlgorithmWarning from '../training/AlgorithmWarning'
import MatchLatency from './MatchLatency'
import MatchStatistics from './MatchStatistics'
import PreparationClock, { PausedPreparationClock } from './PreparationClock'
import SnakeSkinMenu from './SnakeSkinMenu'
import RoundPicker from './RoundPicker'
import { MatchError, MatchSocket, type MatchLobbyData } from './socket'
import ControllerMethodList from './ControllerMethodList'
import { defaultControllerTypes } from './controllerTypes'
import useMatchSubscription from './useMatchSubscription'
import useMatchPlayback from './useMatchPlayback'
import '../training/training.css'

const AlgorithmWorkspace = lazy(() => import('../training/AlgorithmWorkspace'))

type LobbyProps = {
  socket: MatchSocket
  online: boolean
  screen: boolean
  matchId: number
  showInlineBack: boolean
  canJoinByInvite: boolean
  onBack: () => void
}

export default function MatchLobby(props: LobbyProps) {
  const subscription = useMatchSubscription(props.socket, {
    view: 'lobby',
    match_id: props.matchId,
  })
  const { data } = subscription
  if (props.screen && data && 'my_role' in data)
    return <Broadcast data={data} online={props.online} />
  return (
    <MatchLobbyContent
      key={data && 'round_number' in data ? data.round_number : 1}
      {...props}
      subscription={subscription}
    />
  )
}

function MatchLobbyContent({
  socket,
  online,
  matchId,
  canJoinByInvite,
  showInlineBack,
  onBack,
  subscription: { data, error, retry },
}: LobbyProps & { subscription: ReturnType<typeof useMatchSubscription> }) {
  const playback = useMatchPlayback(
    data && 'participants' in data ? data : undefined,
  )
  const [busy, setBusy] = useState(false)
  const notify = useToast()
  const [archivedNumber, setArchivedNumber] = useState<number>()
  const [tab, setTab] = useState<
    'lobby' | 'teams' | 'share' | 'help' | 'history' | 'map' | 'statistics'
  >('lobby')
  const lobbyTabList = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const leaveDialog = useRef<HTMLDialogElement>(null)
  const preparationDialog = useRef<HTMLDialogElement>(null)
  const pausePreparationDialog = useRef<HTMLDialogElement>(null)
  const earlyStartDialog = useRef<HTMLDialogElement>(null)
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
      | 'resume_countdown'
      | 'select_skin'
      | 'next_round'
      | 'finish_match'
      | 'plan_pause'
      | 'change_timer'
      | 'update_round_settings',
    payload: object = {},
  ) {
    setBusy(true)
    try {
      await socket.send(action, { match_id: matchId, ...payload })
      if (action === 'join_match')
        notify('Вы присоединились к матчу.', 'success')
      if (action === 'leave_match') notify('Вы вышли из матча.')
      if (action === 'close_match') notify('Матч закрыт.')
      if (action === 'leave_match' || action === 'close_match') onBack()
      return true
    } catch (error) {
      notify(
        error instanceof MatchError
          ? error.message
          : 'Не удалось выполнить действие. Попробуйте ещё раз.',
        'error',
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  async function confirmAction(
    action:
      | 'leave_match'
      | 'close_match'
      | 'finish_match'
      | 'start_preparation'
      | 'pause_preparation'
      | 'start_match_early',
    confirmation: HTMLDialogElement | null,
  ) {
    if (!confirmation || !(await closeModal(confirmation))) return
    if (!(await act(action)) && confirmation.isConnected)
      confirmation.showModal()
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
  const isOrganizer = data.my_role === 'organizer'
  const isParticipant = data.my_role === 'participant'
  const finished = data.status === 'finished'
  const waiting = data.status === 'waiting'
  const onBreak = data.status === 'break'
  const roundEnded = onBreak || finished
  const completedRounds =
    roundEnded && (data.arena || data.game || data.finish_reason)
      ? [...data.round_results, { ...data, number: data.round_number }]
      : data.round_results
  const archived =
    completedRounds.find((result) => result.number === archivedNumber) ??
    completedRounds.at(-1)
  const organizerPreparing = isOrganizer && data.status === 'preparing'
  const paused = data.status === 'preparation_paused'
  const preparing = data.status === 'preparing' || paused
  const roundLabel = `Раунд ${data.round_number} из ${data.round_schedule.length}`
  const canShareBroadcast = isOrganizer && preparing
  const separateTeams = waiting || canShareBroadcast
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
  const separateHistory =
    (archived !== undefined || (data.rules.championship && !waiting)) &&
    !participantPreparing
  const firstEditable = data.round_number + (waiting || preparing ? 0 : 1)
  const canEditMap =
    isOrganizer && !finished && firstEditable <= data.round_schedule.length
  const lobbyTabs = (
    [
      ['lobby', waiting ? 'Общее' : 'Матч', true],
      ['teams', 'Команды', separateTeams],
      ['share', 'Поделиться', waiting],
      ['help', 'Справка', waiting],
      ['history', 'История раундов', separateHistory],
      ['map', 'Настройки раундов', canEditMap],
      ['share', 'Поделиться', canShareBroadcast],
      [
        'statistics',
        'Статистика',
        isParticipant && !participantPreparing && !waiting,
      ],
    ] as const
  ).filter(([, , available]) => available)
  const showBroadcastLink =
    !waiting && !(preparing && (isOrganizer || isParticipant))
  const showLobbyNavigation = lobbyTabs.length > 1 || showBroadcastLink
  const activeTab = lobbyTabs.some(([id]) => id === tab) ? tab : 'lobby'
  const deadline = data.break_ends_at ?? data.preparation_ends_at

  const breakManagement = isOrganizer && onBreak && (
    <section className="match-controls">
      <h3>Управление перерывом</h3>
      <div className="match-actions">
        <button
          className="match-button"
          disabled={busy || !online}
          onClick={() => {
            dialog.current?.showModal()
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
        {data.break_remaining_seconds != null
          ? 'Следующий раунд завершит паузу и сразу запустит подготовку.'
          : 'По окончании перерыва начнётся доработка алгоритмов.'}
      </p>
    </section>
  )

  const history = (
    <>
      <RoundPicker
        count={data.round_schedule.length}
        available={completedRounds.map(({ number }) => number)}
        skipped={completedRounds
          .filter(({ finish_reason }) => finish_reason)
          .map(({ number }) => number)}
        current={!onBreak && !finished ? data.round_number : undefined}
        selected={archived?.number}
        onSelect={setArchivedNumber}
      />
      {archived ? (
        <ArchivedRound
          key={archived.number}
          data={{
            ...data,
            ...archived,
            round_number: archived.number,
          }}
        />
      ) : (
        <p className="match-muted">Сыгранных раундов пока нет.</p>
      )}
    </>
  )
  const organizerControls = isOrganizer && !finished && !onBreak && (
    <MatchControls
      data={data}
      disabled={busy || !online}
      onStart={() => {
        preparationDialog.current?.showModal()
      }}
      onStartEarly={() => {
        earlyStartDialog.current?.showModal()
      }}
      onPausePreparation={() => {
        pausePreparationDialog.current?.showModal()
      }}
      onResumePreparation={() => void act('resume_preparation')}
      onCancelCountdown={() => void act('cancel_countdown')}
      onResumeCountdown={() => void act('resume_countdown')}
      onCancelMatch={() => {
        dialog.current?.showModal()
      }}
    />
  )
  const matchManagement = (
    <>
      {waiting && organizerControls}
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
          onClick={() => {
            leaveDialog.current?.showModal()
          }}
        >
          Покинуть матч
        </button>
      )}
    </>
  )
  const matchNavigation = showInlineBack ? (
    <nav className="match-inline-navigation" aria-label="Навигация по матчам">
      <a className="match-link" href="#/matches">
        ← Список матчей
      </a>
      <span aria-hidden="true">/</span>
      <span aria-current="page">{matchTitle(data)}</span>
    </nav>
  ) : undefined
  const matchSettings = (
    <section
      className="match-setup-panel match-setup-details"
      aria-labelledby="match-setup-title"
    >
      {waiting && matchNavigation}
      <h2
        id="match-setup-title"
        tabIndex={-1}
        className={waiting && matchNavigation ? 'sr-only' : undefined}
      >
        {participantPreparing ? 'Настройки матча' : matchTitle(data)}
      </h2>
      {participantPreparing && (
        <p className="match-preparation-name">{matchTitle(data)}</p>
      )}
      <dl className="match-setting-summary">
        {preparing && !participantPreparing && (
          <>
            <div>
              <dt>Ваша роль</dt>
              <dd>
                <MatchRoleLabel role={data.my_role} />
              </dd>
            </div>
            <div>
              <dt>Статус матча</dt>
              <dd>
                <MatchStatus
                  match={data}
                  full={data.participant_count >= data.capacity}
                  showProgress={false}
                />
              </dd>
            </div>
            <div>
              <dt>Организатор матча</dt>
              <dd>{data.organizer.name}</dd>
            </div>
          </>
        )}
        {waiting && (
          <>
            <div>
              <dt>Мест для команд</dt>
              <dd>{data.capacity}</dd>
            </div>
          </>
        )}
        <div>
          <dt>{participantPreparing ? 'Размер поля' : 'Размер карты'}</dt>
          <dd>
            {data.board_size} × {data.board_height ?? data.board_size}
          </dd>
        </div>
        <div>
          <dt>
            {preparing
              ? 'Подготовка по расписанию'
              : 'Время на написание алгоритмов'}
          </dt>
          <dd>{data.preparation_minutes} мин.</dd>
        </div>
        <div>
          <dt>Лимит тактов</dt>
          <dd>{data.tick_limit}</dd>
        </div>
        {participantPreparing && (
          <div>
            <dt>Раунды</dt>
            <dd>{data.round_schedule.length}</dd>
          </div>
        )}
        {data.rules.championship && (
          <div>
            <dt>Общий зачёт</dt>
            <dd>
              {scoringTitle(
                data.rules.scoring ?? 'points',
                data.rules.win_weight ?? 70,
              )}
            </dd>
          </div>
        )}
        <div className="match-lobby-methods">
          <dt>Способы создания алгоритма</dt>
          <dd>
            <ControllerMethodList
              methods={allowedControllers}
              className="match-lobby-method-list"
            />
          </dd>
        </div>
        {participantPreparing && (
          <div className="match-preparation-organizer">
            <dt>Организатор</dt>
            <dd>{data.organizer.name}</dd>
          </div>
        )}
      </dl>
    </section>
  )
  const roundNotices = (
    <>
      {data.skipped.length > 0 && (
        <ul className="match-team-list" aria-label="Команды без алгоритма">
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
  )
  const roundPhotos = new Map(
    data.participants.map(({ id, photo_url }) => [id, photo_url]),
  )
  const liveResults = playback.arena
    ? playback.arena.snakes.map((snake, index) => ({
        ...snake,
        place: index + 1,
        status: snake.alive
          ? snake.effects?.shield_ticks
            ? `Щит (${snake.effects.shield_ticks})`
            : snake.movement?.slowed
              ? 'Замедлена'
              : undefined
          : undefined,
      }))
    : data.game && legacyResults(data.game)
  const rosterDetails = (
    <div className={paused ? 'match-setup-panel' : undefined}>
      <div className="match-roster-heading">
        <h2 id="match-roster-title" tabIndex={-1}>
          Команды
        </h2>
        <span>
          {data.participant_count} / {data.capacity}
        </span>
      </div>
      {liveResults ? (
        <>
          <RoundTeamTable results={liveResults} photos={roundPhotos} live />
          {data.runner_waiting && (
            <p className="match-error" role="status">
              Исполнитель Python недоступен. Матч продолжится после
              восстановления.
            </p>
          )}
          {roundNotices}
        </>
      ) : data.participants.length ? (
        <ul className="match-team-list match-participant-list">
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
    </div>
  )
  const completedRound = roundEnded && (
    <div className="match-round-section match-completed-round">
      <ArchivedRound
        data={data}
        afterResults={
          finished ? (
            <button
              className="match-button match-results-back"
              onClick={onBack}
            >
              К матчам
            </button>
          ) : null
        }
      />
      {roundNotices}
    </div>
  )
  const roster = (
    <section className="match-roster" aria-labelledby="match-roster-title">
      {rosterDetails}
      {matchManagement}
    </section>
  )

  return (
    <div
      className={`match-lobby${data.status === 'preparing' ? ' is-preparing' : ''}${preparing ? ' has-preparation-clock' : ''}${finished ? ' is-finished' : ''}${setup ? ' is-setup' : ''}${waiting ? ' is-waiting' : ''}`}
    >
      <div className="match-overview-band match-round-section">
        <div className="match-overview-context">
          {(paused || data.break_remaining_seconds != null) && (
            <PausedPreparationClock
              isBreak={onBreak}
              navigation={matchNavigation}
              remaining={
                data.break_remaining_seconds ??
                data.preparation_remaining_seconds ??
                0
              }
              roundLabel={roundLabel}
            />
          )}
          {deadline !== null && (
            <PreparationClock
              key={deadline}
              navigation={matchNavigation}
              endsAt={deadline}
              serverTime={data.server_time}
              isBreak={onBreak}
              roundLabel={preparing || matchNavigation ? roundLabel : undefined}
              showTimeLabel
            />
          )}
          {!waiting && !preparing && (
            <section
              className="match-setup-panel match-round-section"
              aria-labelledby="match-overview-title"
            >
              {deadline === null &&
                data.break_remaining_seconds == null &&
                matchNavigation}
              <h2
                id="match-overview-title"
                tabIndex={-1}
                className={
                  deadline === null && matchNavigation ? 'sr-only' : undefined
                }
              >
                {matchTitle(data)}
              </h2>
              <dl className="lobby-overview">
                <div>
                  <dt>Ваша роль</dt>
                  <dd>
                    <MatchRoleLabel role={data.my_role} />
                  </dd>
                </div>
                <div>
                  <dt>Статус матча</dt>
                  <dd>
                    <MatchStatus
                      match={data}
                      full={data.participant_count >= data.capacity}
                      showProgress={false}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Раунд</dt>
                  <dd>
                    {data.round_number} из {data.round_schedule.length}
                    {onBreak && ` · далее раунд ${data.round_number + 1}`}
                  </dd>
                </div>
                <div>
                  <dt>Организатор матча</dt>
                  <dd>{data.organizer.name}</dd>
                </div>
              </dl>
            </section>
          )}
        </div>
        {data.rules.championship && <Standings data={data} lobby />}
      </div>
      {data.status === 'countdown' &&
        data.countdown_remaining_seconds != null && (
          <CountdownPausedNotice remaining={data.countdown_remaining_seconds} />
        )}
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
      {isOrganizer && !waiting && !finished && (
        <TournamentControls data={data} disabled={busy || !online} act={act}>
          {onBreak ? breakManagement : organizerControls}
        </TournamentControls>
      )}
      {showLobbyNavigation && (
        <div className="match-view-tabs match-round-section match-lobby-navigation">
          <div
            className="preparation-tabs"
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
                  const buttons =
                    lobbyTabList.current?.querySelectorAll('button')
                  buttons?.[nextIndex]?.focus()
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {showBroadcastLink && (
            <BroadcastLink matchId={data.id} className="match-broadcast-tab" />
          )}
        </div>
      )}
      {separateTeams && (
        <section
          className="match-round-section"
          id="match-teams-panel"
          role="tabpanel"
          aria-labelledby="match-teams-tab"
          hidden={activeTab !== 'teams'}
          tabIndex={0}
        >
          <LobbyTeams
            data={data}
            readyTeams={showReadiness ? readyTeams : undefined}
          />
        </section>
      )}
      {waiting && (
        <section
          className="match-round-section lobby-help"
          id="match-help-panel"
          role="tabpanel"
          aria-labelledby="match-help-tab"
          hidden={activeTab !== 'help'}
          tabIndex={0}
        >
          {activeTab === 'help' && <MatchGuide />}
        </section>
      )}
      {(waiting || canShareBroadcast) && (
        <section
          className="match-round-section lobby-share"
          id="match-share-panel"
          role="tabpanel"
          aria-labelledby="match-share-tab"
          hidden={activeTab !== 'share'}
          tabIndex={0}
        >
          {activeTab === 'share' && (
            <MatchInvitation
              key={canShareBroadcast ? 'broadcast' : 'invitation'}
              matchId={matchId}
              broadcast={canShareBroadcast}
            />
          )}
        </section>
      )}
      {canEditMap && (
        <section
          className="match-round-section match-round-map-panel"
          id="match-map-panel"
          role="tabpanel"
          aria-labelledby="match-map-tab"
          hidden={activeTab !== 'map'}
        >
          {activeTab === 'map' && (
            <>
              <NextRoundSettings
                socket={socket}
                first={firstEditable}
                data={data}
                disabled={busy || !online}
                onSave={(settings) => act('update_round_settings', settings)}
              />
            </>
          )}
        </section>
      )}
      {separateHistory && (
        <section
          className="match-round-section"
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
          className="match-round-section"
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
        role={showLobbyNavigation ? 'tabpanel' : undefined}
        aria-labelledby={showLobbyNavigation ? 'match-lobby-tab' : undefined}
        hidden={activeTab !== 'lobby'}
      >
        {waiting && (
          <dl className="match-setup-panel lobby-overview match-round-section">
            <div>
              <dt>Ваша роль</dt>
              <dd>
                <MatchRoleLabel role={data.my_role} />
              </dd>
            </div>
            <div>
              <dt>Статус матча</dt>
              <dd>
                <MatchStatus
                  match={data}
                  full={data.participant_count >= data.capacity}
                  showProgress={false}
                />
              </dd>
            </div>
            <div>
              <dt>Раунд</dt>
              <dd>
                {data.round_number} из {data.round_schedule.length}
              </dd>
            </div>
            <div>
              <dt>Организатор матча</dt>
              <dd>{data.organizer.name}</dd>
            </div>
          </dl>
        )}
        {roundEnded ? (
          completedRound
        ) : setup || (preparing && !participantPreparing) ? (
          <div className="match-setup-column">{matchSettings}</div>
        ) : data.preparation_ends_at !== null ? null : playback.arena ? (
          <MatchRoundArena
            key={`${data.id}:${data.round_number}`}
            data={data}
            arena={playback.arena}
            status={latency}
            playback={playback}
          />
        ) : (
          <MatchArena data={data} status={latency} />
        )}

        {roundEnded ||
        (isOrganizer && !waiting && separateTeams) ? null : separateTeams ? (
          <div className="lobby-management">{matchManagement}</div>
        ) : participantPreparing ? (
          <Suspense fallback={<p role="status">Загружаем редактор…</p>}>
            <AlgorithmWorkspace
              data={data}
              teamId={data.my_team_id}
              socket={socket}
              online={online}
              roundHistory={history}
              statistics={<MatchStatistics data={data} />}
              matchDetails={
                <>
                  {matchSettings}
                  {myColor && (
                    <SnakeSkinMenu
                      color={myColor}
                      skin={data.snake_skins[data.my_team_id]}
                      disabled={busy || !online}
                      onSelect={(skin) => void act('select_skin', { skin })}
                    />
                  )}
                  <LobbyTeams data={data} compact />
                </>
              }
            />
          </Suspense>
        ) : (
          roster
        )}
        {isOrganizer && waiting && (
          <ModalDialog
            ref={preparationDialog}
            cancelAction
            heading="Начать подготовку?"
            aria-describedby="start-preparation-warning"
            busy={busy}
            footer={
              <button
                type="button"
                className="match-button"
                disabled={
                  busy ||
                  !online ||
                  data.participant_count < data.minimum_players
                }
                onClick={() =>
                  void confirmAction(
                    'start_preparation',
                    preparationDialog.current,
                  )
                }
              >
                Начать подготовку
              </button>
            }
          >
            <p id="start-preparation-warning">
              Новые команды уже не смогут вступить в матч. У участников будет{' '}
              {data.preparation_minutes} мин. на отправку алгоритмов. По
              окончании таймера раунд начнётся автоматически, если алгоритмы
              отправят хотя бы {data.minimum_players} команды.
            </p>
          </ModalDialog>
        )}
        {organizerPreparing && (
          <ModalDialog
            ref={pausePreparationDialog}
            cancelAction
            heading="Приостановить подготовку?"
            aria-describedby="pause-preparation-warning"
            busy={busy}
            footer={
              <button
                type="button"
                className="match-button"
                disabled={busy || !online}
                onClick={() =>
                  void confirmAction(
                    'pause_preparation',
                    pausePreparationDialog.current,
                  )
                }
              >
                Приостановить подготовку
              </button>
            }
          >
            <p id="pause-preparation-warning">
              Таймер остановится. Отправленные версии алгоритмов сохранятся, а
              редактор снова станет доступен командам после возобновления
              подготовки.
            </p>
          </ModalDialog>
        )}
        {organizerPreparing && (
          <ModalDialog
            ref={earlyStartDialog}
            cancelAction
            className="match-early-start-dialog"
            heading="Начать игру досрочно?"
            aria-describedby="early-start-warning"
            busy={busy}
            footer={
              <button
                type="button"
                className="match-button"
                disabled={busy || !online}
                onClick={() =>
                  void confirmAction(
                    'start_match_early',
                    earlyStartDialog.current,
                  )
                }
              >
                Начать игру досрочно
              </button>
            }
          >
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
          </ModalDialog>
        )}
        {isParticipant && waiting && (
          <ModalDialog
            ref={leaveDialog}
            cancelAction
            heading="Покинуть матч?"
            aria-describedby="leave-match-description"
            busy={busy}
            footer={
              <button
                type="button"
                className="match-button"
                disabled={busy || !online}
                onClick={() =>
                  void confirmAction('leave_match', leaveDialog.current)
                }
              >
                {busy ? 'Выходим…' : 'Покинуть матч'}
              </button>
            }
          >
            <p id="leave-match-description">
              Ваше место освободится. Присоединиться снова можно, пока матч
              открыт и есть свободное место.
            </p>
          </ModalDialog>
        )}
        {isOrganizer && !finished && (
          <ModalDialog
            ref={dialog}
            cancelAction
            heading={onBreak ? 'Завершить матч?' : 'Отменить матч?'}
            busy={busy}
            footer={
              <button
                className="match-button"
                disabled={busy || !online}
                onClick={() =>
                  void confirmAction(
                    onBreak ? 'finish_match' : 'close_match',
                    dialog.current,
                  )
                }
              >
                {onBreak ? 'Завершить матч' : 'Отменить матч'}
              </button>
            }
          >
            <p>
              {onBreak
                ? 'Результаты сыгранных раундов сохранятся.'
                : 'Все команды смогут присоединиться к другому матчу.'}
            </p>
          </ModalDialog>
        )}
      </div>
    </div>
  )
}

function ArchivedRound({
  data,
  afterResults,
}: {
  data: MatchLobbyData
  afterResults?: ReactNode
}) {
  const replayData = {
    ...data,
    status: 'finished' as const,
    starts_at: null,
    round_started_at: null,
  }
  const playback = useMatchPlayback(replayData)
  if (data.finish_reason === 'not_enough_algorithms') {
    return (
      <div>
        <p>Раунд пропущен. Для игры нужны алгоритмы хотя бы двух команд.</p>
        {afterResults}
      </div>
    )
  }
  const photos = new Map(
    data.participants.map(({ id, photo_url }) => [id, photo_url]),
  )
  if (!playback.arena) {
    if (!data.game) return afterResults
    const { snakes, winners } = data.game
    const results = legacyResults({
      ...data.game,
      snakes: [...snakes].sort(
        (left, right) =>
          Number(right.alive) - Number(left.alive) || right.score - left.score,
      ),
    })
    return (
      <div className="match-archived-round">
        <div className="match-history-map">
          <MatchArena data={replayData} />
          <p className="match-muted">Кадры повтора не сохранены.</p>
        </div>
        <div>
          <ArchivedRoundResults
            results={results}
            winners={winners}
            photos={photos}
          />
          {afterResults}
        </div>
      </div>
    )
  }
  return (
    <div className="match-archived-round">
      <div className="match-history-map">
        <MatchRoundArena
          data={replayData}
          arena={playback.arena}
          status={null}
          playback={playback}
          archived
        />
        {!playback.available && (
          <p className="match-muted">Кадры повтора не сохранены.</p>
        )}
      </div>
      <div>
        {data.arena && (
          <ArchivedRoundResults
            results={data.arena.results}
            winners={data.arena.winners}
            photos={photos}
          />
        )}
        {afterResults}
      </div>
    </div>
  )
}

function legacyResults(game: NonNullable<MatchLobbyData['game']>) {
  return game.snakes.map((snake, index) => ({
    id: snake.team_id,
    name: snake.name,
    place: index + 1,
    score: snake.score,
    length: snake.body.length,
    alive: snake.alive,
  }))
}
