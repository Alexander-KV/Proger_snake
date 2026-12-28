import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import './mapZoom.css'

const maxZoom = 16

export default function MapZoom({
  width,
  height,
  editable = false,
  children,
}: {
  width: number
  height: number
  editable?: boolean
  children: ReactNode
}) {
  const id = useId()
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number }>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState(false)
  const canPan = zoom > 1 && (!editable || pan)

  function zoomTo(next: number) {
    const view = viewport.current
    if (!view) return
    const scale = next / zoom
    const { clientWidth, clientHeight, scrollLeft, scrollTop } = view
    setZoom(next)
    if (next === 1) setPan(false)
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
      </div>
      <div
        id={id}
        ref={viewport}
        role="region"
        aria-label="Область карты"
        tabIndex={zoom > 1 ? 0 : undefined}
        className="map-zoom-viewport"
        data-pan={canPan || undefined}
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
