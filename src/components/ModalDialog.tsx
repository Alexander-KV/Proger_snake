import { useRef, type ComponentPropsWithRef, type Ref } from 'react'

type Props = Omit<
  ComponentPropsWithRef<'dialog'>,
  'onCancel' | 'onClick' | 'onPointerDown'
> & {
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
  busy = false,
  closeButtonRef,
  closeLabel = 'Закрыть',
  className,
  ...props
}: Props) {
  const pointerStartedOutside = useRef(false)

  return (
    <dialog
      {...props}
      className={className ? `modal-dialog ${className}` : 'modal-dialog'}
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
        if (dismiss) event.currentTarget.close()
      }}
    >
      <button
        ref={closeButtonRef}
        type="button"
        className="dialog-close modal-close"
        aria-label={closeLabel}
        disabled={busy}
        onClick={(event) => event.currentTarget.closest('dialog')?.close()}
      >
        ×
      </button>
      {children}
    </dialog>
  )
}
