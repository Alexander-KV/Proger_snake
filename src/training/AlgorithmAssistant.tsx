import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
} from 'react'
import './assistant.css'

type Message = { role: 'user' | 'assistant'; content: string }
type Connection = 'checking' | 'ready' | 'disabled' | 'offline'

const moveKeys: Partial<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
}

const examples = [
  [
    'Первый алгоритм',
    'Покажи простой первый алгоритм для змейки и объясни, как проверить его на тренировке.',
  ],
  [
    'Безопасный ход',
    'Как выбрать ход, чтобы змейка не врезалась в стену или в своё тело?',
  ],
  ['Поиск еды', 'Как выбрать ближайшую еду и обойти препятствия?'],
] as const

const statusText = {
  checking: 'Проверяем подключение…',
  disabled: 'GigaChat ещё не подключён на сервере. Обратитесь к организатору.',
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

function exitChatFullscreen(element: HTMLElement | null) {
  if (!element || document.fullscreenElement !== element) return false
  void document.exitFullscreen().catch(() => {})
  return true
}

export default function AlgorithmAssistant({ visible }: { visible: boolean }) {
  const id = useId()
  const launcher = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; offsetX: number; offsetY: number }>(
    null,
  )
  const request = useRef<AbortController>(null)
  const enteringFullscreen = useRef(false)
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [connection, setConnection] = useState<Connection>('checking')
  const [checkCount, setCheckCount] = useState(0)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!visible && panel.current?.matches(':popover-open')) {
      panel.current.hidePopover()
    }
  }, [visible])

  useEffect(() => {
    const element = surface.current
    if (!element) return
    function syncFullscreen() {
      const showing = panel.current?.matches(':popover-open')
      if (!showing) exitChatFullscreen(element)
      setExpanded(showing === true && document.fullscreenElement === element)
    }
    element.addEventListener('fullscreenchange', syncFullscreen)
    return () => element.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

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
        !event.defaultPrevented &&
        !document.querySelector('dialog:modal')
      ) {
        event.preventDefault()
        if (exitChatFullscreen(surface.current)) return
        if (expanded) {
          setExpanded(false)
          return
        }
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

  async function toggleExpanded() {
    const element = surface.current
    if (!element || enteringFullscreen.current) return
    if (expanded) {
      if (!exitChatFullscreen(element)) setExpanded(false)
      return
    }
    stopDrag()
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      enteringFullscreen.current = true
      try {
        await element.requestFullscreen()
        return
      } catch {
        // Если браузер ограничивает полноэкранный режим, разворачиваем чат во вкладке.
      } finally {
        enteringFullscreen.current = false
      }
    }
    if (panel.current?.matches(':popover-open')) setExpanded(true)
  }

  function keepExpandedFocus(event: ReactKeyboardEvent<HTMLElement>) {
    if (!expanded || event.key !== 'Tab') return
    const controls = event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not(:disabled), textarea, [tabindex="0"]',
    )
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.target !== (event.shiftKey ? first : last)) return
    const next = event.shiftKey ? last : first
    event.preventDefault()
    next?.focus()
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = draft.trim()
    if (!question || request.current || connection !== 'ready') return

    const control = new AbortController()
    const turn = { role: 'user', content: question } as const
    request.current = control
    setError('')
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
        setError(
          failure instanceof TypeError
            ? 'Связь с сервером прервалась. Попробуйте ещё раз.'
            : failure instanceof Error
              ? failure.message
              : 'Не удалось получить ответ.',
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
        onKeyDown={keepExpandedFocus}
        onToggle={(event) => {
          const opened = event.newState === 'open'
          setOpen(opened)
          if (opened) title.current?.focus()
          else {
            stopDrag()
            exitChatFullscreen(surface.current)
            setExpanded(false)
          }
        }}
      >
        <div className="assistant-surface" ref={surface}>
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
              onClick={() => void toggleExpanded()}
            >
              {expanded ? 'Свернуть' : 'На весь экран'}
            </button>
            <button
              type="button"
              className="assistant-close"
              aria-label="Закрыть чат"
              onClick={() => {
                panel.current?.hidePopover()
                launcher.current?.focus()
              }}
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
                <p>
                  Спросите про стратегию, код Python или ошибку на тренировке.
                </p>
                {connection === 'ready' && (
                  <div className="assistant-examples">
                    {examples.map(([label, prompt]) => (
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
            {error && (
              <p className="assistant-error" role="alert">
                {error}
              </p>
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
                    setError('')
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
              placeholder="Например, как не попасть в тупик?"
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
