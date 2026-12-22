import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
} from 'react'
import { dismissModal } from '../components/modalMotion'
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

function CodeBlock({ code }: { code: string }) {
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
      <div>
        <button
          type="button"
          className="match-link"
          onClick={() => void copy()}
        >
          Копировать код
        </button>
        <span role="status">
          {copyState === 'copied'
            ? 'Скопировано'
            : copyState === 'failed'
              ? 'Выделите код и скопируйте вручную.'
              : ''}
        </span>
      </div>
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
    </div>
  )
}

function Reply({ text }: { text: string }) {
  return text.split(/(```[^\n]*\n[\s\S]*?```)/).map((part, index) => {
    if (!part.trim()) return null
    if (index % 2) {
      const code = part.slice(part.indexOf('\n') + 1, -3).replace(/\n$/, '')
      return <CodeBlock key={index} code={code} />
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
