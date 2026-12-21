export async function dismissModal(
  element: HTMLElement | null,
  dismiss: () => void,
) {
  if (!element || element.hasAttribute('data-closing')) return false
  element.setAttribute('data-closing', '')
  try {
    const animations = element
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === 'modal-exit',
      )
    await Promise.allSettled(animations.map((animation) => animation.finished))
    if (!element.isConnected) return false
    dismiss()
    return true
  } finally {
    element.removeAttribute('data-closing')
  }
}

export function closeModal(dialog: HTMLDialogElement | null) {
  if (!dialog?.open) return Promise.resolve(false)
  return dismissModal(dialog, () => dialog.close())
}
