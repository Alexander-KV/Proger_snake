import type { ReactNode, Ref } from 'react'

export function MatchBackButton({
  onBack,
  label = 'Главное меню',
}: {
  onBack: () => void
  label?: string
}) {
  return (
    <button type="button" className="match-link match-back" onClick={onBack}>
      ← {label}
    </button>
  )
}

export default function MatchPageHeader({
  title,
  headingRef,
  headingId,
  children,
}: {
  title: string
  headingRef: Ref<HTMLHeadingElement>
  headingId?: string
  children?: ReactNode
}) {
  return (
    <header className="match-header">
      <h1 id={headingId} ref={headingRef} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </header>
  )
}
