import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import type { Cell } from '../matches/socket'
import './mapZoom.css'

const maxZoom = 16

export default function MapZoom({
  width,
  height,
  editable = false,
  focus,
  zoomControls,
  children,
}: {
  width: number
  height: number
  editable?: boolean
  focus?: {
    id: number
    cell: Cell
    element: RefObject<HTMLElement | null>
  }
  zoomControls?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number }>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState(false)
  const following = zoom > 1 && focus !== undefined
  const canPan = zoom > 1 && !following && (!editable || pan)
  const focusElement = focus?.element
  const focusId = focus?.id
  const [focusX, focusY] = focus?.cell ?? []

  useLayoutEffect(() => {
    const view = viewport.current
    const head = focusElement?.current
    if (!view || !head || !following) return

    const center = () => {
      const area = view.getBoundingClientRect()
      const bounds = head.getBoundingClientRect()
      view.scrollTo(
        view.scrollLeft +
          bounds.left +
          bounds.width / 2 -
          area.left -
          view.clientWidth / 2,
        view.scrollTop +
          bounds.top +
          bounds.height / 2 -
          area.top -
          view.clientHeight / 2,
      )
    }

    // Читаем положение головы вместе с её анимацией, включая полушаг по воде.
    const animations = head.getAnimations()
    let frame = 0
    const followFrame = () => {
      center()
      if (
        animations.some(
          (animation) => animation.pending || animation.playState === 'running',
        )
      )
        frame = requestAnimationFrame(followFrame)
    }

    followFrame()
    const observer = new ResizeObserver(center)
    observer.observe(view)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [following, focusElement, focusId, focusX, focusY, zoom, width, height])

  function zoomTo(next: number) {
    const view = viewport.current
    if (!view) return
    const scale = next / zoom
    const { clientWidth, clientHeight, scrollLeft, scrollTop } = view
    setZoom(next)
    if (next === 1) setPan(false)
    if (focus && next > 1) return
    requestAnimationFrame(() => {
      view.scrollTo(
        (scrollLeft + clientWidth / 2) * scale - clientWidth / 2,
        (scrollTop + clientHeight / 2) * scale - clientHeight / 2,
      )
    })
  }

  return (
    <div
      className="map-zoom"
      style={{ '--map-width': width, '--map-height': height } as CSSProperties}
    >
      <div
        className="map-zoom-controls"
        role="group"
        aria-label="Масштаб карты"
      >
        <button
          type="button"
          className="match-button"
          aria-label="Уменьшить карту"
          aria-controls={id}
          disabled={zoom === 1}
          onClick={() => zoomTo(zoom / 2)}
        >
          −
        </button>
        <button
          type="button"
          className="match-button"
          aria-label="Показать всю карту"
          aria-controls={id}
          title="Показать всю карту"
          onClick={() => zoomTo(1)}
        >
          {zoom * 100}%
        </button>
        <button
          type="button"
          className="match-button"
          aria-label="Приблизить карту"
          aria-controls={id}
          disabled={zoom === maxZoom}
          onClick={() => zoomTo(zoom * 2)}
        >
          +
        </button>
        {editable && (
          <button
            type="button"
            className="match-button"
            aria-pressed={pan}
            aria-controls={id}
            disabled={zoom === 1}
            onClick={() => setPan(!pan)}
          >
            Перемещать
          </button>
        )}
        {zoom > 1 && zoomControls}
      </div>
      <div
        id={id}
        ref={viewport}
        role="region"
        aria-label="Область карты"
        tabIndex={zoom > 1 && !following ? 0 : undefined}
        className="map-zoom-viewport"
        data-pan={canPan || undefined}
        data-following={following || undefined}
        style={{ aspectRatio: width / height }}
        onPointerDown={(event) => {
          if (!canPan || event.pointerType !== 'mouse' || event.button !== 0)
            return
          const view = event.currentTarget
          if (
            event.clientX - view.getBoundingClientRect().left >=
              view.clientWidth ||
            event.clientY - view.getBoundingClientRect().top >=
              view.clientHeight
          )
            return
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            left: view.scrollLeft,
            top: view.scrollTop,
          }
          view.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (!start || !event.currentTarget.hasPointerCapture(event.pointerId))
            return
          event.currentTarget.scrollTo(
            start.left + start.x - event.clientX,
            start.top + start.y - event.clientY,
          )
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      >
        <div
          className="map-zoom-content"
          style={{ '--map-zoom-width': `${zoom * 100}%` } as CSSProperties}
          inert={editable && canPan}
        >
          {children}
        </div>
      </div>
    </div>
  )
}
