import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { pythonLanguage } from '@codemirror/lang-python'
import { classHighlighter, highlightCode } from '@lezer/highlight'
import ModalDialog from '../components/ModalDialog'
import { closeModal, dismissModal } from '../components/modalMotion'
import mascot from '../assets/assistant-mascot.webp'
import { useToast } from '../components/useToast'
import type { ControllerType } from '../matches/controllerTypes'
import './assistant.css'

type Message = { role: 'user' | 'assistant'; content: string }
type Connection = 'checking' | 'ready' | 'disabled' | 'offline'

const moveKeys: Partial<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
}

const examples = {
  python: [
    [
      'Первый алгоритм',
      'Покажи простой алгоритм Python и шаги для его проверки.',
    ],
    [
      'Вода и повороты',
      'Как обработать водный полушаг в decide(state, memory)?',
    ],
  ],
  blocks: [
    [
      'Первая схема',
      'Как собрать первый алгоритм из блоков «Если → То» и «Иначе»?',
    ],
    ['Баллы за ход', 'Как работают баллы за ход и какие веса попробовать?'],
  ],
  neural: [
    [
      'Обучить модель',
      'Как обучить нейросеть для Snake Arena и что такое награда?',
    ],
    [
      'Загрузить .snakeai',
      'Как экспортировать ZIP в .snakeai и отправить модель в матч?',
    ],
  ],
} as const satisfies Record<
  ControllerType,
  readonly (readonly [string, string])[]
>

const statusText = {
  checking: 'Проверяем подключение…',
  disabled: 'ИИ-помощник сейчас недоступен. Обратитесь к организатору.',
  offline: 'Не удалось связаться с помощником.',
}

async function assistantRequest<T>(
  path: string,
  signal: AbortSignal,
  body?: { messages: Message[] },
) {
  const response = await fetch('/api/assistant/' + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
    cache: 'no-store',
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw new Error(
      typeof result?.detail === 'string'
        ? result.detail
        : 'Не удалось отправить вопрос. Попробуйте ещё раз.',
    )
  }
  return result as T
}

function Robot() {
  return (
    <span className="assistant-robot" aria-hidden="true">
      <span className="assistant-robot-face" />
    </span>
  )
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const isPython = !language || language === 'python' || language === 'py'
  const content = useMemo(() => {
    if (!isPython) return code

    const tokens: ReactNode[] = []
    highlightCode(
      code,
      pythonLanguage.parser.parse(code),
      classHighlighter,
      (text, classes) => {
        tokens.push(
          classes ? (
            <span key={tokens.length} className={classes}>
              {text}
            </span>
          ) : (
            text
          ),
        )
      },
      () => tokens.push('\n'),
    )
    return tokens
  }, [code, isPython])
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  )

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  return (
    <div className="assistant-code">
      <div className="assistant-code-tools">
        <button
          type="button"
          className="match-button assistant-code-copy"
          aria-label="Копировать код"
          title={copyState === 'copied' ? 'Код скопирован' : 'Копировать код'}
          onClick={() => void copy()}
        >
          <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {copyState === 'copied' ? (
              <path d="m5 12 4 4L19 6" />
            ) : (
              <>
                <rect x="8" y="8" width="12" height="12" rx="1" />
                <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
              </>
            )}
          </svg>
        </button>
      </div>
      <pre tabIndex={0} aria-label={isPython ? 'Код Python' : 'Код'}>
        <code>{content}</code>
      </pre>
      <span
        role="status"
        className={copyState === 'failed' ? 'assistant-code-error' : 'sr-only'}
      >
        {copyState === 'copied'
          ? 'Код скопирован'
          : copyState === 'failed'
            ? 'Выделите код и скопируйте вручную.'
            : ''}
      </span>
    </div>
  )
}

function Reply({ text }: { text: string }) {
  return text.split(/(```[^\n]*\n[\s\S]*?```)/).map((part, index) => {
    if (!part.trim()) return null
    if (index % 2) {
      const lineEnd = part.indexOf('\n')
      const language = part.slice(3, lineEnd).trim().toLowerCase()
      const code = part.slice(lineEnd + 1, -3).replace(/\r?\n$/, '')
      return <CodeBlock key={index} code={code} language={language} />
    }
    return <p key={index}>{part.trim()}</p>
  })
}

export default function AlgorithmAssistant({
  visible,
  controller,
}: {
  visible: boolean
  controller: ControllerType
}) {
  const id = useId()
  const launcher = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; offsetX: number; offsetY: number }>(
    null,
  )
  const request = useRef<AbortController>(null)
  const backdropPointer = useRef(false)
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [connection, setConnection] = useState<Connection>('checking')
  const [checkCount, setCheckCount] = useState(0)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState('')
  const notify = useToast()

  useEffect(() => {
    if (!visible && panel.current?.matches(':popover-open')) {
      panel.current.hidePopover()
    }
  }, [visible])

  useEffect(() => {
    if (!open) return
    const control = new AbortController()
    void assistantRequest<{ available: boolean }>('status', control.signal)
      .then(({ available }) => {
        if (!control.signal.aborted)
          setConnection(available ? 'ready' : 'disabled')
      })
      .catch(() => {
        if (!control.signal.aborted) setConnection('offline')
      })
    return () => control.abort()
  }, [open, checkCount])

  useEffect(() => {
    if (!open) return
    function dismiss(event: KeyboardEvent) {
      if (
        event.key === 'Escape' &&
        !expanded &&
        !event.defaultPrevented &&
        !document.querySelector('dialog:modal')
      ) {
        event.preventDefault()
        panel.current?.hidePopover()
        launcher.current?.focus()
      }
    }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [open, expanded])

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [open, messages, pending])

  function moveChat(left: number, top: number) {
    const chat = panel.current
    if (!chat) return
    chat.style.setProperty('--assistant-left', `${left}px`)
    chat.style.setProperty('--assistant-top', `${top}px`)
    chat.dataset.positioned = ''
  }

  function startDrag(event: PointerEvent<HTMLElement>) {
    const chat = panel.current
    if (
      !chat ||
      expanded ||
      drag.current ||
      !event.isPrimary ||
      event.button !== 0 ||
      (event.target instanceof Element && event.target.closest('button'))
    )
      return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    chat.dataset.dragging = ''
    const { left, top } = chat.getBoundingClientRect()
    drag.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - left,
      offsetY: event.clientY - top,
    }
  }

  function dragChat(event: PointerEvent<HTMLElement>) {
    const active = drag.current
    if (active?.pointerId !== event.pointerId) return
    moveChat(event.clientX - active.offsetX, event.clientY - active.offsetY)
  }

  function stopDrag() {
    drag.current = null
    if (panel.current) delete panel.current.dataset.dragging
  }

  function moveWithKeys(event: ReactKeyboardEvent<HTMLHeadingElement>) {
    const delta = moveKeys[event.key]
    const chat = panel.current
    if (!chat || expanded || !delta) return
    event.preventDefault()
    const { left, top } = chat.getBoundingClientRect()
    moveChat(left + delta[0], top + delta[1])
  }

  function toggleExpanded() {
    stopDrag()
    backdropPointer.current = false
    if (expanded) void dismissModal(panel.current, () => setExpanded(false))
    else setExpanded(true)
  }

  function closeChat() {
    const chat = panel.current
    if (!chat) return
    function hide() {
      chat?.hidePopover()
      launcher.current?.focus()
    }
    if (expanded) void dismissModal(chat, hide)
    else hide()
  }

  useEffect(() => {
    const chat = panel.current
    if (!expanded || !chat) return

    function keepFocus(event: KeyboardEvent) {
      if (event.key !== 'Tab' || !chat) return
      const controls = chat.querySelectorAll<HTMLElement>(
        'button:not(:disabled), textarea, [tabindex="0"]',
      )
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.target !== (event.shiftKey ? first : last)) return
      event.preventDefault()
      const next = event.shiftKey ? last : first
      next?.focus()
    }

    chat.addEventListener('keydown', keepFocus)
    return () => chat.removeEventListener('keydown', keepFocus)
  }, [expanded])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = draft.trim()
    if (!question || request.current || connection !== 'ready') return

    const control = new AbortController()
    const turn = { role: 'user', content: question } as const
    request.current = control
    setDraft('')
    setPending(question)
    try {
      const { answer } = await assistantRequest<{ answer: string }>(
        'chat',
        control.signal,
        { messages: [...messages.slice(-6), turn] },
      )
      if (!control.signal.aborted) {
        setMessages([...messages, turn, { role: 'assistant', content: answer }])
      }
    } catch (failure) {
      if (!control.signal.aborted) {
        setDraft(question)
        notify(
          failure instanceof TypeError
            ? 'Связь с сервером прервалась. Попробуйте ещё раз.'
            : failure instanceof Error
              ? failure.message
              : 'Не удалось получить ответ.',
          'error',
        )
      }
    } finally {
      if (request.current === control) {
        request.current = null
        if (!control.signal.aborted) setPending('')
      }
    }
  }

  const thread: Message[] = pending
    ? [...messages, { role: 'user', content: pending }]
    : messages

  return (
    <div className="algorithm-assistant">
      <button
        type="button"
        ref={launcher}
        className="match-button assistant-launcher"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Robot />
        ИИ-помощник
      </button>
      <section
        ref={panel}
        id={id}
        popover="manual"
        role="dialog"
        aria-labelledby={id + '-title'}
        aria-modal={expanded || undefined}
        className="assistant-chat"
        data-expanded={expanded ? '' : undefined}
        onPointerDown={(event) => {
          backdropPointer.current =
            expanded && event.target === event.currentTarget
        }}
        onClick={(event) => {
          if (backdropPointer.current && event.target === event.currentTarget) {
            closeChat()
          }
          backdropPointer.current = false
        }}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setOpen(opened)
          if (opened) title.current?.focus()
          else {
            stopDrag()
            setExpanded(false)
          }
        }}
      >
        <div className="assistant-surface">
          <header
            className="assistant-header"
            onPointerDown={startDrag}
            onPointerMove={dragChat}
            onLostPointerCapture={stopDrag}
          >
            <Robot />
            <h3
              ref={title}
              tabIndex={expanded ? -1 : 0}
              id={id + '-title'}
              aria-keyshortcuts={
                expanded ? undefined : 'ArrowUp ArrowDown ArrowLeft ArrowRight'
              }
              title={
                expanded ? undefined : 'Перетащите за шапку или нажмите стрелки'
              }
              onKeyDown={moveWithKeys}
            >
              ИИ-помощник
            </h3>
            <button
              type="button"
              className="assistant-expand"
              onClick={toggleExpanded}
            >
              {expanded ? 'Свернуть' : 'На весь экран'}
            </button>
            <button
              type="button"
              className="assistant-close"
              aria-label="Закрыть чат"
              onClick={closeChat}
            >
              <span className="assistant-close-mark" aria-hidden="true" />
            </button>
          </header>
          <div className="assistant-content" ref={log} tabIndex={0}>
            <div
              className="assistant-thread"
              role="log"
              aria-label="Сообщения чата"
            >
              {thread.map(({ role, content }, index) => (
                <article key={index} className={`assistant-message is-${role}`}>
                  <h4>{role === 'assistant' ? 'Помощник' : 'Вы'}</h4>
                  {role === 'assistant' ? (
                    <Reply text={content} />
                  ) : (
                    <p>{content}</p>
                  )}
                </article>
              ))}
            </div>
            {thread.length === 0 && (
              <div className="assistant-intro">
                <p>Спросите про правила, алгоритмы или обучение нейросети.</p>
                {connection === 'ready' && (
                  <div className="assistant-examples">
                    {examples[controller].map(([label, prompt]) => (
                      <button
                        type="button"
                        className="match-button"
                        key={label}
                        onClick={() => {
                          setDraft(prompt)
                          input.current?.focus()
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {pending && (
              <p className="assistant-waiting" role="status">
                Помощник готовит ответ…
              </p>
            )}
          </div>
          <form
            className="assistant-form"
            onSubmit={(event) => void send(event)}
          >
            {connection !== 'ready' && (
              <div className="assistant-connection">
                <p role="status">{statusText[connection]}</p>
                {connection !== 'checking' && (
                  <button
                    type="button"
                    className="match-link"
                    onClick={() => {
                      setConnection('checking')
                      setCheckCount((count) => count + 1)
                    }}
                  >
                    Проверить подключение
                  </button>
                )}
              </div>
            )}
            <div className="assistant-compose">
              <label htmlFor={id + '-question'}>Вопрос</label>
              {messages.length > 0 && (
                <button
                  type="button"
                  className="match-link"
                  disabled={!!pending}
                  onClick={() => {
                    setMessages([])
                    input.current?.focus()
                  }}
                >
                  Новый чат
                </button>
              )}
            </div>
            <textarea
              ref={input}
              id={id + '-question'}
              value={draft}
              rows={2}
              maxLength={6000}
              readOnly={!!pending}
              aria-describedby={id + '-notice'}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Введите вопрос о Snake Arena"
            />
            <div className="assistant-send">
              <p id={id + '-notice'}>Сообщения чата передаются GigaChat.</p>
              <button
                type="submit"
                className="match-button is-primary"
                disabled={connection !== 'ready' || !draft.trim() || !!pending}
              >
                {pending ? 'Ждём ответ…' : 'Отправить'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  )
}

const sidebarMinWidth = 176
const sidebarMaxWidth = 480

type Chat = { id: number; name?: string; messages: Message[]; draft: string }
type ChatState = { chats: Chat[]; activeId: number }

function loadChats(storageKey: string): ChatState {
  try {
    const saved: Partial<ChatState> | null = JSON.parse(
      localStorage.getItem(storageKey) ?? 'null',
    )
    if (Array.isArray(saved?.chats)) {
      const chats = saved.chats.filter(
        (chat) =>
          chat &&
          Number.isSafeInteger(chat.id) &&
          typeof chat.draft === 'string' &&
          (chat.name === undefined || typeof chat.name === 'string') &&
          Array.isArray(chat.messages) &&
          chat.messages.every(
            (message) =>
              message &&
              (message.role === 'user' || message.role === 'assistant') &&
              typeof message.content === 'string',
          ),
      )
      if (chats.length) {
        const active = chats.find((chat) => chat.id === saved.activeId)
        return { chats, activeId: (active ?? chats[chats.length - 1]).id }
      }
    }
  } catch {
    // Без доступа к хранилищу чаты доступны в пределах открытой страницы.
  }
  return { chats: [{ id: 1, messages: [], draft: '' }], activeId: 1 }
}

function chatTitle(chat: Chat) {
  return chat.name ?? chat.messages[0]?.content ?? 'Новый чат'
}

export function AssistantWorkspace({
  visible,
  storageKey,
  controller,
}: {
  visible: boolean
  storageKey: string
  controller: ControllerType
}) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const lastScrolledChat = useRef<{
    id: number
    history: Message[]
    pending?: Message
  }>(null)
  const request = useRef<AbortController>(null)
  const workspace = useRef<HTMLDivElement>(null)
  const chatTarget = useRef<number>(null)
  const resizeStart = useRef<{ x: number; width: number }>(null)
  const [sidebarWidth, setSidebarWidth] = useState(220)
  const renameDialog = useRef<HTMLDialogElement>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [chatState, setChatState] = useState(() => loadChats(storageKey))
  const { chats, activeId } = chatState
  const nextId = useRef(
    chats.reduce((max, chat) => Math.max(max, chat.id), 0) + 1,
  )
  const [connection, setConnection] = useState<Connection>('checking')
  const [checkCount, setCheckCount] = useState(0)
  const [pending, setPending] = useState<{ id: number; message: Message }>()
  const notify = useToast()
  const history = chats.filter((item) => item.messages.length > 0)
  const chat = chats.find((item) => item.id === activeId)!
  const waiting = pending?.id === activeId
  const messages = waiting ? [...chat.messages, pending.message] : chat.messages

  useEffect(() => {
    if (!visible) return
    const control = new AbortController()
    void assistantRequest<{ available: boolean }>('status', control.signal)
      .then(({ available }) => {
        if (!control.signal.aborted)
          setConnection(available ? 'ready' : 'disabled')
      })
      .catch(() => {
        if (!control.signal.aborted) setConnection('offline')
      })
    return () => control.abort()
  }, [visible, checkCount])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(chatState))
    } catch {
      // Переписка остаётся доступной на открытой странице.
    }
  }, [storageKey, chatState])

  useEffect(() => () => request.current?.abort(), [])
  const pendingMessage = waiting ? pending.message : undefined
  useEffect(() => {
    if (!visible || !log.current) return
    const previous = lastScrolledChat.current
    if (
      previous?.id === activeId &&
      previous.history === chat.messages &&
      previous.pending === pendingMessage
    )
      return
    log.current.scrollTop = log.current.scrollHeight
    lastScrolledChat.current = {
      id: activeId,
      history: chat.messages,
      pending: pendingMessage,
    }
  }, [visible, activeId, chat.messages, pendingMessage])

  function updateChat(
    chatId: number,
    update: Partial<Pick<Chat, 'name' | 'messages' | 'draft'>>,
  ) {
    setChatState((state) => ({
      ...state,
      chats: state.chats.map((item) =>
        item.id === chatId ? { ...item, ...update } : item,
      ),
    }))
  }

  function newChat() {
    const chatId = nextId.current++
    setChatState((state) => ({
      activeId: chatId,
      chats: [
        ...state.chats.filter(
          (item) => item.messages.length > 0 || item.id === pending?.id,
        ),
        { id: chatId, messages: [], draft: '' },
      ],
    }))
    input.current?.focus()
  }

  function resizeSidebar(width: number) {
    const total = workspace.current?.clientWidth ?? 0
    setSidebarWidth(
      Math.max(
        sidebarMinWidth,
        Math.min(Math.round(width), Math.floor(total * 0.45), sidebarMaxWidth),
      ),
    )
  }

  function openRename(item: Chat) {
    chatTarget.current = item.id
    setName(chatTitle(item).slice(0, 80))
    renameDialog.current?.showModal()
    renameInput.current?.focus()
    renameInput.current?.select()
  }

  async function renameChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = name.trim()
    const target = chatTarget.current
    if (target !== null && title && (await closeModal(renameDialog.current)))
      updateChat(target, { name: title })
  }

  async function deleteChat() {
    const target = chatTarget.current
    if (
      target === null ||
      pending?.id === target ||
      !(await closeModal(deleteDialog.current))
    )
      return
    const empty = { id: nextId.current++, messages: [], draft: '' }
    setChatState((state) => {
      const remaining = state.chats.filter((item) => item.id !== target)
      const next = remaining.at(-1) ?? empty
      return {
        chats: remaining.length ? remaining : [next],
        activeId: state.activeId === target ? next.id : state.activeId,
      }
    })
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = chat.draft.trim()
    if (!content || request.current || connection !== 'ready') return
    const message = { role: 'user', content } as const
    const control = new AbortController()
    request.current = control
    setPending({ id: chat.id, message })
    try {
      const { answer } = await assistantRequest<{ answer: string }>(
        'chat',
        control.signal,
        { messages: [...chat.messages.slice(-6), message] },
      )
      if (!control.signal.aborted)
        updateChat(chat.id, {
          draft: '',
          messages: [
            ...chat.messages,
            message,
            { role: 'assistant', content: answer },
          ],
        })
    } catch (error) {
      if (!control.signal.aborted) {
        notify(
          error instanceof TypeError
            ? 'Связь с сервером прервалась. Попробуйте ещё раз.'
            : error instanceof Error
              ? error.message
              : 'Не удалось получить ответ.',
          'error',
        )
      }
    } finally {
      if (request.current === control) {
        request.current = null
        if (!control.signal.aborted) setPending(undefined)
      }
    }
  }

  return (
    <div
      className="assistant-workspace"
      ref={workspace}
      style={
        { '--assistant-sidebar-width': `${sidebarWidth}px` } as CSSProperties
      }
    >
      <aside
        className="assistant-chats"
        id={id + '-sidebar'}
        aria-labelledby={id + '-chats'}
      >
        <div className="assistant-sidebar-header">
          <h3 id={id + '-chats'}>Чаты</h3>
          <button
            type="button"
            className="match-button is-primary"
            aria-label="Новый чат"
            title="Новый чат"
            onClick={newChat}
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
        <ul>
          {history.map((item) => {
            const title = chatTitle(item)
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="assistant-chat-select"
                  title={title}
                  aria-current={item.id === activeId ? 'true' : undefined}
                  onClick={() =>
                    setChatState((state) => ({ ...state, activeId: item.id }))
                  }
                >
                  <svg
                    aria-hidden="true"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  >
                    <path d="M4 5h16v12H9l-5 3V5Z" />
                  </svg>
                  <span>{title}</span>
                </button>
                <div className="assistant-chat-actions">
                  <button
                    type="button"
                    className="match-button"
                    aria-label="Переименовать чат"
                    title="Переименовать чат"
                    aria-haspopup="dialog"
                    onClick={() => openRename(item)}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m14 6 4 4M4 20l4-.8L20 7a2.8 2.8 0 0 0-4-4L4.8 15 4 20Z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="match-button"
                    aria-label="Удалить чат"
                    title="Удалить чат"
                    aria-haspopup="dialog"
                    disabled={pending?.id === item.id}
                    onClick={() => {
                      chatTarget.current = item.id
                      deleteDialog.current?.showModal()
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 6h16M9 6V3h6v3m3 0-1 14H7L6 6m4 4v6m4-6v6" />
                    </svg>
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </aside>
      <div
        className="assistant-sidebar-resize"
        role="separator"
        tabIndex={0}
        aria-label="Ширина списка чатов"
        aria-orientation="vertical"
        aria-controls={id + '-sidebar'}
        aria-valuetext={`${sidebarWidth} пикселей`}
        aria-valuenow={sidebarWidth}
        aria-valuemin={sidebarMinWidth}
        aria-valuemax={sidebarMaxWidth}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          const sidebar = event.currentTarget.previousElementSibling
          if (!sidebar) return
          resizeStart.current = {
            x: event.clientX,
            width: sidebar.getBoundingClientRect().width,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const start = resizeStart.current
          if (start && event.currentTarget.hasPointerCapture(event.pointerId))
            resizeSidebar(start.width + event.clientX - start.x)
        }}
        onLostPointerCapture={() => {
          resizeStart.current = null
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          const width =
            event.currentTarget.previousElementSibling?.getBoundingClientRect()
              .width ?? sidebarWidth
          resizeSidebar(width + (event.key === 'ArrowLeft' ? -16 : 16))
        }}
      />
      <div className="assistant-workspace-chat">
        <div
          className="assistant-content"
          ref={log}
          tabIndex={0}
          aria-label="Область переписки"
        >
          {messages.length === 0 ? (
            <div className="assistant-welcome">
              <div className="assistant-welcome-copy">
                <h4>Привет! Готовы к матчу?</h4>
                <p>
                  Помогу придумать стратегию для змейки, разобраться в Python
                  или найти ошибку в алгоритме.
                </p>
              </div>
              <img
                src={mascot}
                alt="Багровая змейка приветствует команду"
                width="250"
                height="250"
              />
            </div>
          ) : (
            <div
              className="assistant-thread"
              role="log"
              aria-label="Сообщения чата"
            >
              {messages.map(({ role, content }, index) => (
                <article key={index} className={`assistant-message is-${role}`}>
                  <h4>{role === 'assistant' ? 'Помощник' : 'Вы'}</h4>
                  {role === 'assistant' ? (
                    <Reply text={content} />
                  ) : (
                    <p>{content}</p>
                  )}
                </article>
              ))}
            </div>
          )}
          {messages.length === 0 && connection === 'ready' && (
            <div className="assistant-starters" aria-label="Примеры вопросов">
              {examples[controller].map(([label, prompt]) => (
                <button
                  type="button"
                  className="match-button"
                  key={label}
                  onClick={() => {
                    updateChat(activeId, { draft: prompt })
                    input.current?.focus()
                  }}
                >
                  {label} <span aria-hidden="true">→</span>
                </button>
              ))}
            </div>
          )}
          {waiting && (
            <p className="assistant-workspace-waiting" role="status">
              Помощник готовит ответ…
            </p>
          )}
        </div>
        <form className="assistant-form" onSubmit={(event) => void send(event)}>
          {connection !== 'ready' && (
            <div className="assistant-connection">
              <p role="status">{statusText[connection]}</p>
              {connection !== 'checking' && (
                <button
                  type="button"
                  className="match-link"
                  onClick={() => {
                    setConnection('checking')
                    setCheckCount((count) => count + 1)
                  }}
                >
                  Проверить подключение
                </button>
              )}
            </div>
          )}
          <div className="assistant-workspace-compose">
            <label className="sr-only" htmlFor={id}>
              Вопрос
            </label>
            <textarea
              ref={input}
              id={id}
              value={waiting ? '' : chat.draft}
              rows={1}
              maxLength={6000}
              readOnly={waiting}
              aria-describedby={`${id}-notice ${id}-shortcuts`}
              onKeyDown={(event) => {
                if (
                  event.key !== 'Enter' ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                )
                  return
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }}
              onChange={(event) =>
                updateChat(activeId, { draft: event.target.value })
              }
              placeholder="Напишите вопрос…"
            />
            <button
              type="submit"
              className="match-button is-primary"
              aria-label="Отправить"
              title="Отправить"
              disabled={
                connection !== 'ready' || !chat.draft.trim() || !!pending
              }
            >
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 19V5m-6 6 6-6 6 6" />
              </svg>
            </button>
          </div>
          <div className="assistant-composer-caption match-muted">
            <p id={id + '-notice'}>Сообщения чата передаются GigaChat.</p>
            <p id={id + '-shortcuts'}>
              Enter — отправить · Shift+Enter — новая строка
            </p>
          </div>
        </form>
      </div>
      <ModalDialog
        ref={renameDialog}
        heading="Переименовать чат"
        cancelAction
        footer={
          <button
            type="submit"
            form={id + '-rename'}
            className="match-button"
            disabled={!name.trim()}
          >
            Сохранить
          </button>
        }
      >
        <form
          id={id + '-rename'}
          className="assistant-rename-form"
          onSubmit={(event) => void renameChat(event)}
        >
          <label htmlFor={id + '-name'}>Название чата</label>
          <input
            ref={renameInput}
            id={id + '-name'}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
          />
        </form>
      </ModalDialog>
      <ModalDialog
        ref={deleteDialog}
        heading="Удалить чат?"
        aria-describedby={id + '-delete-warning'}
        cancelAction
        footer={
          <button
            type="button"
            className="match-button"
            onClick={() => void deleteChat()}
          >
            Удалить чат
          </button>
        }
      >
        <p id={id + '-delete-warning'}>
          История и черновик этого чата будут удалены без возможности
          восстановления.
        </p>
      </ModalDialog>
    </div>
  )
}
