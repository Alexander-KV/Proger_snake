import DialogIcon from '../components/DialogIcon'
import ModalDialog from '../components/ModalDialog'
import { closeModal } from '../components/modalMotion'
import BlockEditor from '../blocks/BlockEditor'
import { assignRuleColors, loadProgram } from '../blocks/program'
import { EditorView } from '@codemirror/view'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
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
import { useTabScroll } from './useTabScroll'

function TrainingPanelToggle({
  open,
  onClick,
}: {
  open: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="match-button algorithm-training-toggle"
      aria-expanded={open}
      aria-controls={open ? 'algorithm-training-panel' : undefined}
      onClick={onClick}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <rect x="3" y="5" width="18" height="14" rx="1" />
        <path d="M14 5v14" />
      </svg>
      Тестовый матч
    </button>
  )
}

function versionKind(version?: AlgorithmVersion): ControllerType {
  if (version?.blocks) return 'blocks'
  return version?.model_id === undefined ? 'python' : 'neural'
}

const editorMinShare = 35
const editorMaxShare = 70

const workspaceTabs = [
  { id: 'editor', label: 'Алгоритм' },
  { id: 'assistant', label: 'ИИ-помощник' },
  { id: 'versions', label: 'Версии' },
  { id: 'match', label: 'Матч' },
  { id: 'history', label: 'История раундов' },
  { id: 'statistics', label: 'Статистика' },
] as const

type WorkspaceTab = (typeof workspaceTabs)[number]['id']

const versionDate = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const versionTime = new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' })

function VersionRow({
  version,
  disabled,
  onOpen,
  onSelect,
  onRename,
}: {
  version: AlgorithmVersion
  disabled: boolean
  onOpen: () => void
  onSelect: () => void
  onRename: (name: string) => Promise<boolean>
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
  const submittedAt = new Date(version.submitted_at * 1000)
  const openLabel = version.blocks
    ? 'Блоки'
    : version.model_id === undefined
      ? 'Код'
      : 'Модель'

  return (
    <li className="algorithm-version">
      <div className="algorithm-version-name">
        <strong>{version.name}</strong>
        <span className="match-muted">
          {controllerLabels[versionKind(version)]}
        </span>
      </div>
      <time dateTime={submittedAt.toISOString()}>
        <span>{versionTime.format(submittedAt)}</span>
        <span className="match-muted">{versionDate.format(submittedAt)}</span>
      </time>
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
        <div className="match-actions algorithm-version-actions">
          <button
            className="match-button"
            onClick={onOpen}
            aria-label={`Открыть: ${openLabel}`}
          >
            {openLabel}
          </button>
          <button
            className="match-button algorithm-version-rename-button"
            aria-label="Переименовать версию"
            title="Переименовать версию"
            disabled={disabled}
            ref={renameButton}
            onClick={() => setEdit(version.name)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            >
              <path d="m14 6 4 4M4 20l4-.8L20 7a2.8 2.8 0 0 0-4-4L4.8 15 4 20Z" />
            </svg>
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
  const [tab, setTab] = useTabScroll<WorkspaceTab>('editor')
  const [helpTab, setHelpTab] = useState<'docs' | 'rules'>('docs')
  const helpButton = useRef<HTMLButtonElement>(null)
  const helpDialog = useRef<HTMLDialogElement>(null)
  const replaceCodeDialog = useRef<HTMLDialogElement>(null)
  const pendingVersion = useRef<AlgorithmVersion>(null)
  const helpTabs = useRef<HTMLDivElement>(null)
  const [training, setTraining] = useState(true)
  const [editorShare, setEditorShare] = useState(60)
  const panelDrag = useRef<{ x: number; share: number; width: number }>(null)

  function resizeEditor(share: number) {
    setEditorShare(
      Math.min(editorMaxShare, Math.max(editorMinShare, Math.round(share))),
    )
  }
  const allowedControllers = data
    ? (data.allowed_controller_types ?? defaultControllerTypes)
    : availableControllerTypes
  const versions =
    data?.versions.toSorted(
      (a, b) => b.submitted_at - a.submitted_at || b.id - a.id,
    ) ?? []
  const selectedVersion = versions.find((item) => item.selected)
  const matchVersion = selectedVersion ?? versions[0]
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
    if (data && mode === 'neural') setTraining(false)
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

  function openVersion(version: AlgorithmVersion) {
    if (version.source !== undefined) {
      pendingVersion.current = version
      replaceCodeDialog.current?.showModal()
      return
    }

    setTab('editor')
    if (version.blocks) {
      chooseController('blocks')
      setBlocks(assignRuleColors(version.blocks))
      setNotice(`Блоки «${version.name}» открыты в редакторе.`)
    } else {
      chooseController('neural')
      setTraining(false)
      setModelId(version.model_id)
    }
  }

  async function replaceCode() {
    const version = pendingVersion.current
    if (
      version?.source === undefined ||
      !(await closeModal(replaceCodeDialog.current))
    )
      return
    setTab('editor')
    chooseController('python')
    setSource(version.source)
    setNotice(`Код «${version.name}» открыт в редакторе.`)
    requestAnimationFrame(() => editor.current?.focus())
  }

  const controllerPicker =
    data || allowedControllers.length > 1 ? (
      <fieldset
        className="controller-switch"
        aria-label="Способы создания алгоритма"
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
    )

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
                    ?.focus({ preventScroll: true })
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
      {tab === 'versions' && actionError && (
        <p className="match-error" role="alert">
          {actionError}
        </p>
      )}
      <div
        id="preparation-panel-editor"
        role={data ? 'tabpanel' : undefined}
        aria-labelledby={data ? 'preparation-tab-editor' : undefined}
        hidden={tab !== 'editor'}
        className={`algorithm-workspace${data ? ' is-match-editor' : ''}${training ? ' has-training' : ''}`}
        style={{ '--editor-share': editorShare } as CSSProperties}
      >
        {data && (
          <div className="algorithm-workspace-toolbar">
            {controllerPicker}
            <TrainingPanelToggle
              open={training}
              onClick={() => setTraining(!training)}
            />
          </div>
        )}
        {controllerMode !== 'neural' && actionError && (
          <p className="match-error" role="alert">
            {actionError}
          </p>
        )}
        <section
          id="algorithm-editor-panel"
          className="algorithm-panel"
          aria-label="Редактор алгоритма"
        >
          {!data && (
            <div className="training-heading">
              <h3>Способ создания алгоритма</h3>
              {training && controllerMode === 'python' && (
                <AlgorithmAssistant visible={tab === 'editor'} />
              )}
            </div>
          )}
          {!data && controllerPicker}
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
                    }
                  : undefined
              }
            />
          ) : (
            <>
              <div className="algorithm-editor-card">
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
                    <div className="algorithm-editor-bar">
                      <strong>Python</strong>
                      <span>{size} / 8000 байт</span>
                    </div>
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
              </div>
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
        {data && training && (
          <div
            className="algorithm-panel-divider"
            role="separator"
            tabIndex={0}
            aria-label="Ширина редактора алгоритма"
            aria-orientation="vertical"
            aria-controls="algorithm-editor-panel"
            aria-valuemin={editorMinShare}
            aria-valuemax={editorMaxShare}
            aria-valuenow={editorShare}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return
              const divider = event.currentTarget
              const left = divider.previousElementSibling
              const right = divider.nextElementSibling
              if (!left || !right) return
              const width =
                left.getBoundingClientRect().width +
                right.getBoundingClientRect().width
              if (!width) return
              divider.focus()
              divider.setPointerCapture(event.pointerId)
              panelDrag.current = {
                x: event.clientX,
                share: editorShare,
                width,
              }
            }}
            onPointerMove={(event) => {
              const drag = panelDrag.current
              if (
                drag &&
                event.currentTarget.hasPointerCapture(event.pointerId)
              )
                resizeEditor(
                  drag.share + ((event.clientX - drag.x) * 100) / drag.width,
                )
            }}
            onLostPointerCapture={() => {
              panelDrag.current = null
            }}
            onKeyDown={(event) => {
              const sizes = {
                ArrowLeft: editorShare - 2,
                ArrowRight: editorShare + 2,
                Home: editorMinShare,
                End: editorMaxShare,
              }
              const share = sizes[event.key as keyof typeof sizes]
              if (typeof share !== 'number') return
              event.preventDefault()
              resizeEditor(share)
            }}
          />
        )}
        <TrainingScreen
          key={key}
          compact={!!data}
          hidden={!training}
          storageKey={data ? `${key}-test-match` : undefined}
          source={controllerMode === 'python' ? source : undefined}
          modelId={controllerMode === 'neural' ? modelId : undefined}
          blocks={controllerMode === 'blocks' ? blocks : undefined}
          teamId={data?.my_team_id ?? `solo-${teamId}`}
          snakeColor={data?.snake_colors[data.my_team_id]}
          snakeSkin={data?.snake_skins[data.my_team_id]}
        />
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
            <div className="algorithm-versions-heading">
              <h2>Версии алгоритма</h2>
              <span className="match-muted">Всего: {data.versions.length}</span>
            </div>
            {matchVersion ? (
              <>
                <div className="algorithm-versions-current">
                  <span className="match-muted">
                    Алгоритм для ближайшего раунда
                  </span>
                  <div>
                    <strong>{matchVersion.name}</strong>
                    {selectedVersion && (
                      <span className="match-muted">Выбрана вручную</span>
                    )}
                  </div>
                </div>
                <div className="algorithm-versions-columns" aria-hidden="true">
                  <span>Версия</span>
                  <span>Отправлена</span>
                  <span>Действия</span>
                </div>
                <ul>
                  {versions.map((version) => (
                    <VersionRow
                      key={version.id}
                      version={version}
                      disabled={busy || !online}
                      onOpen={() => openVersion(version)}
                      onSelect={() =>
                        void act('select_version', { version_id: version.id })
                      }
                      onRename={(name) =>
                        act('rename_version', { version_id: version.id, name })
                      }
                    />
                  ))}
                </ul>
                <p className="match-muted algorithm-versions-note">
                  Если версия не выбрана вручную, используется последняя
                  отправленная.
                </p>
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
        ref={replaceCodeDialog}
        heading="Заменить текущий код?"
        aria-describedby="replace-version-code-warning"
        onClose={() => {
          pendingVersion.current = null
        }}
        cancelAction
        footer={
          <button
            type="button"
            className="match-button"
            onClick={() => void replaceCode()}
          >
            Заменить код
          </button>
        }
      >
        <p id="replace-version-code-warning">
          Текущий код в редакторе будет стёрт и заменён кодом выбранной версии.
        </p>
      </ModalDialog>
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
