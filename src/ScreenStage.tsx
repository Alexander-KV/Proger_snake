import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

export default function ScreenStage<Page extends { key: string }>({
  page,
  render,
}: {
  page: Page
  render: (page: Page) => ReactNode
}) {
  const [visible, setVisible] = useState<Page | null>(null)
  const [slowPage, setSlowPage] = useState<Page | null>(null)
  const [crossfading, setCrossfading] = useState(false)
  const candidate = useRef<HTMLDivElement>(null)
  const animation = useRef<ViewTransition | null>(null)
  const pending = visible?.key === page.key ? null : page

  useEffect(() => {
    const element = candidate.current
    if (!pending || !element) return

    let cancelled = false
    const timer = window.setTimeout(() => setSlowPage(pending), 3000)
    const promote = () => {
      if (cancelled || element.querySelector('[data-screen-pending]')) return
      observer.disconnect()
      window.clearTimeout(timer)

      const show = () => {
        if (cancelled) return
        setVisible(pending)
        setSlowPage(null)
      }

      if (
        !visible ||
        !document.startViewTransition ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        show()
        return
      }

      animation.current?.skipTransition()
      flushSync(() => setCrossfading(true))
      const current = document.startViewTransition(() => flushSync(show))
      animation.current = current
      const finish = () => {
        if (animation.current !== current) return
        animation.current = null
        setCrossfading(false)
      }
      void current.finished.then(finish, finish)
    }

    const observer = new MutationObserver(promote)
    observer.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-screen-pending'],
    })
    queueMicrotask(promote)
    return () => {
      cancelled = true
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [pending, visible])

  useEffect(() => {
    if (!visible || document.activeElement !== document.body) return
    const heading = document.querySelector<HTMLElement>(
      '.screen-content:not([hidden]) main :is(h1, h2)[tabindex="-1"]',
    )
    heading?.focus({ preventScroll: true })
  }, [visible])

  return (
    <>
      {[visible, pending].map((screen) =>
        screen ? (
          <div
            key={screen.key}
            ref={screen === pending ? candidate : null}
            className={
              crossfading && screen !== pending
                ? 'screen-content is-transitioning'
                : 'screen-content'
            }
            hidden={screen === pending}
            inert={screen === pending}
          >
            {render(screen.key === page.key ? page : screen)}
          </div>
        ) : null,
      )}
      {pending && slowPage === pending && (
        <div className="screen-loading" role="status">
          <span className="screen-loading-icon" aria-hidden="true">
            <span className="screen-loading-snake" />
          </span>
          <span>Загрузка...</span>
        </div>
      )}
    </>
  )
}
