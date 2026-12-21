import {
  useId,
  useRef,
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref,
} from 'react'

import { closeModal } from './modalMotion'

type Props = Omit<
  ComponentPropsWithRef<'dialog'>,
  'aria-labelledby' | 'onCancel' | 'onClick' | 'onPointerDown'
> & {
  heading: ReactNode
  footer?: ReactNode
  busy?: boolean
  closeButtonRef?: Ref<HTMLButtonElement>
  closeLabel?: string
}

function isOutsideDialog(element: HTMLElement, x: number, y: number) {
  const { top, right, bottom, left } = element.getBoundingClientRect()
  return x < left || x >= right || y < top || y >= bottom
}

export default function ModalDialog({
  children,
  heading,
  footer,
  busy = false,
  closeButtonRef,
  closeLabel = 'Закрыть',
  className,
  ...props
}: Props) {
  const pointerStartedOutside = useRef(false)
  const headingId = useId()

  return (
    <dialog
      {...props}
      className={className ? `modal-dialog ${className}` : 'modal-dialog'}
      aria-labelledby={headingId}
      onCancel={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        pointerStartedOutside.current =
          event.target === event.currentTarget &&
          isOutsideDialog(event.currentTarget, event.clientX, event.clientY)
      }}
      onClick={(event) => {
        const dismiss =
          !busy &&
          pointerStartedOutside.current &&
          event.target === event.currentTarget &&
          isOutsideDialog(event.currentTarget, event.clientX, event.clientY)
        pointerStartedOutside.current = false
        if (dismiss) void closeModal(event.currentTarget)
      }}
    >
      <header className="modal-header">
        <h2 id={headingId}>{heading}</h2>
        <button
          ref={closeButtonRef}
          type="button"
          className="dialog-close modal-close"
          aria-label={closeLabel}
          disabled={busy}
          onClick={(event) =>
            void closeModal(event.currentTarget.closest('dialog'))
          }
        >
          ×
        </button>
      </header>
      {children != null && children !== false && (
        <div className="modal-body">{children}</div>
      )}
      {footer != null && footer !== false && (
        <footer className="modal-footer">{footer}</footer>
      )}
    </dialog>
  )
}
