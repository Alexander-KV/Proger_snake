import DialogIcon from '../components/DialogIcon'
import ModalDialog from '../components/ModalDialog'
import BlockEditor from '../blocks/BlockEditor'
import { assignRuleColors, loadProgram } from '../blocks/program'
import { EditorView } from '@codemirror/view'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  requestId,
  type AlgorithmVersion,
  type MatchLobbyData,
  type MatchSocket,
} from '../matches/socket'
import { AlgorithmEditor, template } from './AlgorithmEditor'
import AlgorithmAssistant, { AssistantWorkspace } from './AlgorithmAssistant'
import AlgorithmHelp from './AlgorithmHelp'
import { MatchRules } from '../matches/MatchGuide'
import {
  availableControllerTypes,
  controllerLabels,
  defaultControllerTypes,
  type ControllerType,
} from '../matches/controllerTypes'
import NeuralWorkspace from '../neural/NeuralWorkspace'
import { trainingRequest, type Validation } from './api'
import TrainingScreen from './TrainingScreen'
import { legacyTrainingDraftKey, trainingDraftKey } from './drafts'

function versionKind(version?: AlgorithmVersion): ControllerType {
  if (version?.blocks) return 'blocks'
  return version?.model_id === undefined ? 'python' : 'neural'
}

const workspaceTabs = [
  { id: 'editor', label: 'Алгоритм' },
  { id: 'assistant', label: 'ИИ-помощник' },
  { id: 'versions', label: 'Версии' },
  { id: 'match', label: 'Матч' },
  { id: 'history', label: 'История раундов' },
  { id: 'statistics', label: 'Статистика' },
] as const

type WorkspaceTab = (typeof workspaceTabs)[number]['id']

const timeFormat = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short',
  timeStyle: 'short',
})

function VersionRow({
  version,
  disabled,
  onOpen,
  onSelect,
  onRename,
  implicit,
}: {
  version: AlgorithmVersion
  disabled: boolean
  onOpen: () => void
  onSelect: () => void
  onRename: (name: string) => Promise<boolean>
  implicit: boolean
}) {
  const [edit, setEdit] = useState<string>()
  const renameButton = useRef<HTMLButtonElement>(null)

  function closeRename() {
    setEdit(undefined)
    requestAnimationFrame(() => renameButton.current?.focus())
  }

  const focusName = useCallback((input: HTMLInputElement | null) => {
    input?.focus()
    input?.select()
  }, [])
  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (edit?.trim() && (await onRename(edit))) closeRename()
  }
  return (
    <li className="algorithm-version">
      <div>
        <strong>{version.name}</strong>
        <span className="match-muted">
          {controllerLabels[versionKind(version)]}
        </span>
        <time dateTime={new Date(version.submitted_at * 1000).toISOString()}>
          {timeFormat.format(version.submitted_at * 1000)}
        </time>
        {version.selected && (
          <span className="algorithm-selected">Выбрана для матча</span>
        )}
        {implicit && (
          <span className="match-muted">Используется по умолчанию</span>
        )}
      </div>
      {edit !== undefined ? (
        <form
          onSubmit={(event) => void rename(event)}
          className="algorithm-rename"
        >
          <label>
            Имя версии
            <input
              ref={focusName}
              value={edit}
              maxLength={80}
              required
              onChange={(event) => setEdit(event.target.value)}
            />
          </label>
          <div className="match-actions">
            <button
              type="button"
              className="match-button"
              disabled={disabled}
              onClick={closeRename}
            >
              Отмена
            </button>
            <button
              className="match-button is-primary"
              disabled={disabled || !edit.trim()}
            >
              Сохранить имя
            </button>
          </div>
        </form>
      ) : (
        <div className="match-actions">
          <button className="match-link" onClick={onOpen}>
            {version.blocks
              ? 'Открыть блоки'
              : version.model_id === undefined
                ? 'Открыть код'
                : 'Открыть модель'}
          </button>
          <button
            className="match-link"
            disabled={disabled}
            ref={renameButton}
            onClick={() => setEdit(version.name)}
          >
            Переименовать
          </button>
          {!version.selected && (
            <button
              className="match-button is-primary"
              disabled={disabled}
              onClick={onSelect}
            >
              Выбрать для матча
            </button>
          )}
        </div>
      )}
    </li>
  )
}

export default function AlgorithmWorkspace({
  data,
  teamId,
  socket,
  online = false,
  matchDetails,
  roundHistory,
  statistics,
  username,
}: {
  teamId: number
  username?: string
  data?: MatchLobbyData
  socket?: MatchSocket
  online?: boolean
  matchDetails?: ReactNode
  roundHistory?: ReactNode
  statistics?: ReactNode
}) {
  const tabs = roundHistory
    ? workspaceTabs
    : workspaceTabs.filter(({ id }) => id !== 'history')
  const key = data
    ? `snake-arena-draft-${data.my_team_id}-${data.id}`
    : trainingDraftKey(teamId)
  const legacyKey = !data && username ? legacyTrainingDraftKey(username) : key
  const [source, setSource] = useState(() => {
    try {
      return (
        localStorage.getItem(key) ?? localStorage.getItem(legacyKey) ?? template
      )
    } catch {
      return template
    }
  })
  const blocksKey = `${key}-blocks`
  const [blocks, setBlocks] = useState(() => {
    try {
      if (localStorage.getItem(blocksKey) === null)
        return loadProgram(`${legacyKey}-blocks`)
    } catch {
      // Если хранилище недоступно, редактор откроет пример.
    }
    return loadProgram(blocksKey)
  })
  const [tab, setTab] = useState<WorkspaceTab>('editor')
  const [helpTab, setHelpTab] = useState<'docs' | 'rules'>('docs')
  const helpButton = useRef<HTMLButtonElement>(null)
  const helpDialog = useRef<HTMLDialogElement>(null)
  const helpTabs = useRef<HTMLDivElement>(null)
  const [training, setTraining] = useState(!data)
  const allowedControllers = data
    ? (data.allowed_controller_types ?? defaultControllerTypes)
    : availableControllerTypes
  const selectedVersion = data?.versions.find((item) => item.selected)
  const matchVersion = selectedVersion ?? data?.versions.at(-1)
  const teamName = data?.participants.find(
    (team) => team.id === data.my_team_id,
  )?.name
  const [preferredController, setControllerMode] = useState<ControllerType>(
    versionKind(matchVersion),
  )
  const controllerMode = allowedControllers.includes(preferredController)
    ? preferredController
    : allowedControllers[0]
  const [modelId, setModelId] = useState(matchVersion?.model_id)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [checked, setChecked] = useState<{
    source: string
    result: Validation
  }>()
  const editor = useRef<EditorView>(null)
  const submission = useRef<{ id: string; source: string }>(undefined)
  const modelSubmission = useRef<{ id: string; modelId: number }>(undefined)
  const size = new TextEncoder().encode(source).length
  const sourceIssue = !source.trim()
    ? 'Напишите код Python, чтобы проверить алгоритм.'
    : size > 8000
      ? 'Сократите код до 8000 байт.'
      : ''
  const canSubmit = !sourceIssue
  const validation = checked?.source === source ? checked.result : undefined

  useEffect(() => {
    try {
      localStorage.setItem(key, source)
    } catch {
      // Черновик остаётся доступен в редакторе.
    }
  }, [key, source])

  useEffect(() => {
    try {
      localStorage.setItem(blocksKey, JSON.stringify(blocks))
    } catch {
      // Черновик остаётся доступен в редакторе.
    }
  }, [blocksKey, blocks])

  async function act(action: string, payload: object, id?: string) {
    if (!socket || !data) return false
    setBusy(true)
    setNotice('')
    setActionError('')
    try {
      await socket.send(action, { match_id: data.id, ...payload }, id)
      return true
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : 'Не удалось сохранить изменение.',
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    const payload = controllerMode === 'blocks' ? { blocks } : { source }
    const fingerprint = JSON.stringify(payload)
    if (submission.current?.source !== fingerprint)
      submission.current = { id: requestId(), source: fingerprint }
    if (await act('submit_version', payload, submission.current.id)) {
      submission.current = undefined
      setNotice('Версия отправлена.')
    }
  }

  async function submitModel(modelId: number) {
    if (modelSubmission.current?.modelId !== modelId)
      modelSubmission.current = { id: requestId(), modelId }
    const saved = await act(
      'submit_version',
      { model_id: modelId },
      modelSubmission.current.id,
    )
    if (saved) modelSubmission.current = undefined
    return saved
  }

  function chooseController(mode: ControllerType) {
    if (controllerMode === mode) return
    setControllerMode(mode)
    setTraining(!data)
    setNotice('')
    setActionError('')
  }

  async function check() {
    setChecking(true)
    setActionError('')
    setNotice('')
    setChecked(undefined)
    try {
      const result = await trainingRequest<Validation>('/validate', {
        method: 'POST',
        body: { source },
      })
      setChecked({ source, result })
    } catch (failure) {
      setActionError(
        failure instanceof Error ? failure.message : 'Проверка недоступна.',
      )
    } finally {
      setChecking(false)
    }
  }

  function jumpTo(line: number) {
    const view = editor.current
    if (!view || view.state.doc.lines < line || line < 1) return
    const target = view.state.doc.line(line)
    view.dispatch({
      selection: { anchor: target.from, head: target.to },
      scrollIntoView: true,
    })
    view.focus()
  }

  return (
    <div className="preparation-workspace">
      <div className="preparation-navigation">
        {data && (
          <div
            className="preparation-tabs"
            role="tablist"
            aria-label="Подготовка к матчу"
          >
            {tabs.map(({ id, label }, index) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`preparation-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`preparation-panel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(event) => {
                  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
                  if (!keys.includes(event.key)) return
                  event.preventDefault()
                  const last = tabs.length - 1
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? last
                        : (index +
                            (event.key === 'ArrowLeft' ? -1 : 1) +
                            tabs.length) %
                          tabs.length
                  setTab(tabs[next].id)
                  document
                    .getElementById(`preparation-tab-${tabs[next].id}`)
                    ?.focus()
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="match-button preparation-help-button"
          ref={helpButton}
          aria-haspopup="dialog"
          onClick={() => helpDialog.current?.showModal()}
        >
          Справка <DialogIcon />
        </button>
      </div>
      {(tab === 'versions' ||
        (tab === 'editor' && controllerMode !== 'neural')) &&
        actionError && (
          <p className="match-error" role="alert">
            {actionError}
          </p>
        )}
      <div
        id="preparation-panel-editor"
        role={data ? 'tabpanel' : undefined}
        aria-labelledby={data ? 'preparation-tab-editor' : undefined}
        hidden={tab !== 'editor'}
        className={`algorithm-workspace${training ? ' has-training' : ''}`}
      >
        <section className="algorithm-panel" aria-labelledby="algorithm-title">
          <div className="training-heading">
            <h3 id="algorithm-title">Способ создания алгоритма</h3>
            {training && controllerMode === 'python' && (
              <AlgorithmAssistant visible={tab === 'editor'} />
            )}
          </div>
          {allowedControllers.length > 1 ? (
            <fieldset
              className="controller-switch"
              aria-labelledby="algorithm-title"
            >
              <div className="match-actions">
                {allowedControllers.map((kind) => (
                  <label key={kind}>
                    <input
                      type="radio"
                      name="controller-mode"
                      checked={controllerMode === kind}
                      onChange={() => chooseController(kind)}
                    />
                    {controllerLabels[kind]}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <p className="match-muted">{controllerLabels[controllerMode]}</p>
          )}
          {data && (
            <p
              role="status"
              className={matchVersion ? 'algorithm-selected' : 'match-muted'}
            >
              {teamName && <strong>Команда {teamName} · </strong>}
              {matchVersion
                ? `К раунду готова версия «${matchVersion.name}» (${controllerLabels[versionKind(matchVersion)]})`
                : 'Алгоритм для раунда ещё не отправлен'}
            </p>
          )}
          {controllerMode === 'neural' ? (
            <NeuralWorkspace
              key={teamId}
              teamId={teamId}
              modelId={modelId}
              onChoose={(id) => {
                setModelId(id)
                if (data) setTraining(false)
                setActionError('')
              }}
              match={
                data
                  ? {
                      selectedModelId: selectedVersion?.model_id,
                      canSubmit: online && !busy,
                      submitError: actionError,
                      onSubmit: submitModel,
                      training,
                      onTraining: () => setTraining(!training),
                    }
                  : undefined
              }
            />
          ) : (
            <>
              {controllerMode === 'blocks' ? (
                <BlockEditor
                  program={blocks}
                  onChange={(program) => {
                    setBlocks(assignRuleColors(program))
                    setNotice('')
                  }}
                />
              ) : (
                <>
                  <p className="match-muted">Python · {size} / 8000 байт</p>
                  <AlgorithmEditor
                    editorRef={editor}
                    source={source}
                    onChange={setSource}
                  />
                  {sourceIssue && (
                    <p className="match-error" role="status">
                      {sourceIssue}
                    </p>
                  )}
                </>
              )}
              <div className="match-actions algorithm-actions">
                {controllerMode === 'python' && (
                  <button
                    className="match-button"
                    disabled={checking || !canSubmit}
                    onClick={() => void check()}
                  >
                    {checking ? 'Проверяем…' : 'Проверить код'}
                  </button>
                )}
                {data && (
                  <button
                    className="match-button is-primary"
                    disabled={
                      busy ||
                      !online ||
                      (controllerMode === 'python' && !canSubmit)
                    }
                    onClick={() => void submit()}
                  >
                    {busy ? 'Отправляем…' : 'Отправить алгоритм'}
                  </button>
                )}
              </div>
              {data && (
                <div className="preparation-editor-tools">
                  <button
                    type="button"
                    className="match-button"
                    aria-expanded={training}
                    onClick={() => setTraining(!training)}
                  >
                    {training
                      ? 'Закрыть тестовую карту'
                      : 'Открыть тестовую карту'}
                  </button>
                </div>
              )}
              {notice && (
                <p role="status" className="match-muted">
                  {notice}
                </p>
              )}
              {controllerMode === 'python' && validation?.ok && (
                <p role="status">На контрольном снимке решение корректно.</p>
              )}
              {controllerMode === 'python' && validation?.error && (
                <div className="match-error" role="alert">
                  {validation.error.message}
                  {validation.error.line && (
                    <button
                      className="match-link"
                      onClick={() => jumpTo(validation.error!.line!)}
                    >
                      Строка {validation.error.line}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
        {training && (
          <TrainingScreen
            source={controllerMode === 'python' ? source : undefined}
            modelId={controllerMode === 'neural' ? modelId : undefined}
            blocks={controllerMode === 'blocks' ? blocks : undefined}
            teamId={data?.my_team_id ?? `solo-${teamId}`}
            snakeColor={data?.snake_colors[data.my_team_id]}
            snakeSkin={data?.snake_skins[data.my_team_id]}
          />
        )}
      </div>
      {data && (
        <>
          <section
            id="preparation-panel-versions"
            role="tabpanel"
            aria-labelledby="preparation-tab-versions"
            hidden={tab !== 'versions'}
            className="algorithm-versions match-setup-panel"
          >
            {data.versions.length ? (
              <>
                <p className="match-muted">
                  Выберите версию для ближайшего раунда. Пока выбор не сделан,
                  используется последняя отправленная.
                </p>
                <ul>
                  {data.versions.map((version, index) => (
                    <VersionRow
                      key={version.id}
                      version={version}
                      disabled={busy || !online}
                      implicit={
                        index === data.versions.length - 1 && !selectedVersion
                      }
                      onOpen={() => {
                        setTab('editor')
                        if (version.blocks) {
                          chooseController('blocks')
                          setBlocks(assignRuleColors(version.blocks))
                          setNotice(
                            `Блоки «${version.name}» открыты в редакторе.`,
                          )
                        } else if (version.model_id !== undefined) {
                          chooseController('neural')
                          setTraining(false)
                          setModelId(version.model_id)
                        } else {
                          chooseController('python')
                          setSource(version.source)
                          setNotice(`Код «${version.name}» открыт в редакторе.`)
                          requestAnimationFrame(() => editor.current?.focus())
                        }
                      }}
                      onSelect={() =>
                        void act('select_version', { version_id: version.id })
                      }
                      onRename={(name) =>
                        act('rename_version', { version_id: version.id, name })
                      }
                    />
                  ))}
                </ul>
              </>
            ) : (
              <p className="match-muted">
                После отправки здесь появится первая версия.
              </p>
            )}
          </section>
          <div
            id="preparation-panel-match"
            role="tabpanel"
            aria-labelledby="preparation-tab-match"
            className="preparation-match-details"
            hidden={tab !== 'match'}
          >
            {matchDetails}
          </div>
          {roundHistory && (
            <section
              id="preparation-panel-history"
              role="tabpanel"
              aria-labelledby="preparation-tab-history"
              className="match-setup-panel"
              hidden={tab !== 'history'}
            >
              {tab === 'history' && roundHistory}
            </section>
          )}
          <section
            id="preparation-panel-statistics"
            role="tabpanel"
            aria-labelledby="preparation-tab-statistics"
            className="match-setup-panel"
            hidden={tab !== 'statistics'}
          >
            {tab === 'statistics' && statistics}
          </section>
        </>
      )}
      {data && (
        <section
          id="preparation-panel-assistant"
          role="tabpanel"
          aria-labelledby="preparation-tab-assistant"
          hidden={tab !== 'assistant'}
        >
          <AssistantWorkspace
            key={key}
            storageKey={`${key}-assistant-chats`}
            visible={tab === 'assistant'}
          />
        </section>
      )}
      <ModalDialog
        ref={helpDialog}
        onClose={() => helpButton.current?.focus()}
        className="preparation-help-dialog"
        heading="Справка"
      >
        <div
          ref={helpTabs}
          className="preparation-tabs"
          role="tablist"
          aria-label="Разделы справки"
        >
          {(['docs', 'rules'] as const).map((id) => (
            <button
              type="button"
              key={id}
              role="tab"
              id={`help-tab-${id}`}
              aria-selected={helpTab === id}
              aria-controls={`help-panel-${id}`}
              tabIndex={helpTab === id ? 0 : -1}
              onClick={() => setHelpTab(id)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                  return
                event.preventDefault()
                const next = id === 'docs' ? 'rules' : 'docs'
                setHelpTab(next)
                helpTabs.current
                  ?.querySelector<HTMLButtonElement>(`#help-tab-${next}`)
                  ?.focus()
              }}
            >
              {id === 'docs'
                ? 'Документация по написанию алгоритмов'
                : 'Правила'}
            </button>
          ))}
        </div>
        <div
          className="preparation-help-content"
          role="tabpanel"
          id="help-panel-docs"
          aria-labelledby="help-tab-docs"
          hidden={helpTab !== 'docs'}
          tabIndex={0}
        >
          <AlgorithmHelp />
        </div>
        <div
          className="preparation-help-content"
          role="tabpanel"
          id="help-panel-rules"
          aria-labelledby="help-tab-rules"
          hidden={helpTab !== 'rules'}
          tabIndex={0}
        >
          <MatchRules />
        </div>
      </ModalDialog>
    </div>
  )
}
