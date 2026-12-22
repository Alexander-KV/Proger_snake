import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { ToastContext, type ShowToast, type ToastKind } from './useToast'
import './toasts.css'

type Notification = { id: number; message: string; kind: ToastKind }

const labels = {
  success: 'Готово',
  info: 'Информация',
  warning: 'Внимание',
  error: 'Ошибка',
} satisfies Record<ToastKind, string>

function currentLayer() {
  const dialogs = Array.from(document.querySelectorAll('dialog:modal'))
  return (
    document.activeElement?.closest('dialog:modal') ??
    dialogs.at(-1) ??
    document.querySelector('.assistant-chat:popover-open') ??
    document.fullscreenElement ??
    document.body
  )
}

function Toast({
  notification: { id, kind, message },
  dismiss,
}: {
  notification: Notification
  dismiss: (id: number) => void
}) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (kind === 'error' || hovered || focused) return
    const timer = window.setTimeout(
      () => dismiss(id),
      kind === 'warning' ? 8000 : 5000,
    )
    return () => window.clearTimeout(timer)
  }, [dismiss, focused, hovered, id, kind])

  return (
    <article
      className={`toast toast-${kind}`}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false)
      }}
    >
      <span className="toast-icon" aria-hidden="true" />
      <div>
        <strong>{labels[kind]}</strong>
        <p>{message}</p>
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label="Закрыть уведомление"
        onClick={() => dismiss(id)}
      >
        ×
      </button>
    </article>
  )
}

function ToastViewport({
  notifications,
  dismiss,
}: {
  notifications: Notification[]
  dismiss: (id: number) => void
}) {
  const viewport = useRef<HTMLElement>(null)
  const [announcement, setAnnouncement] = useState<Notification>()
  const latest = notifications.at(-1)

  useLayoutEffect(() => {
    const element = viewport.current
    element?.showPopover?.()
    return () => {
      if (element?.isConnected) element.hidePopover?.()
    }
  }, [])

  useEffect(() => {
    if (!latest) return
    const frame = requestAnimationFrame(() => setAnnouncement(latest))
    return () => cancelAnimationFrame(frame)
  }, [latest])

  return (
    <section
      className="toast-viewport"
      ref={viewport}
      popover="manual"
      aria-label="Уведомления"
    >
      <div className="sr-only" role="status" aria-atomic="true">
        {announcement &&
          announcement.id === latest?.id &&
          `${labels[announcement.kind]}. ${announcement.message}`}
      </div>
      {notifications.map((notification) => (
        <Toast
          key={notification.id}
          notification={notification}
          dismiss={dismiss}
        />
      ))}
    </section>
  )
}

export default function ToastProvider({ children }: { children: ReactNode }) {
  const nextId = useRef(0)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [layer, setLayer] = useState<Element>(() => document.body)
  const visible = notifications.length > 0

  const notify = useCallback<ShowToast>((message, kind = 'info') => {
    const text = message.trim()
    if (!text) return
    const id = ++nextId.current
    setLayer(currentLayer())
    setNotifications((items) => [
      ...items
        .filter((item) => item.message !== text || item.kind !== kind)
        .slice(-2),
      { id, kind, message: text },
    ])
  }, [])

  const dismiss = useCallback((id: number) => {
    setNotifications((items) => items.filter((item) => item.id !== id))
  }, [])

  useEffect(() => {
    if (!visible) return
    function syncLayer(event?: Event) {
      if (
        event?.target instanceof HTMLElement &&
        event.target.classList.contains('toast-viewport')
      )
        return
      setLayer(currentLayer())
    }
    syncLayer()
    document.addEventListener('toggle', syncLayer, true)
    document.addEventListener('fullscreenchange', syncLayer)
    const observer = new MutationObserver(() => {
      if (!layer.isConnected) syncLayer()
    })
    if (layer !== document.body)
      observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      document.removeEventListener('toggle', syncLayer, true)
      document.removeEventListener('fullscreenchange', syncLayer)
      observer.disconnect()
    }
  }, [layer, visible])

  return (
    <ToastContext value={notify}>
      {children}
      {visible &&
        createPortal(
          <ToastViewport notifications={notifications} dismiss={dismiss} />,
          layer,
        )}
    </ToastContext>
  )
}
