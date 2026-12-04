import { useEffect, useRef } from 'react'
import AlgorithmWorkspace from './AlgorithmWorkspace'
import './training.css'

export default function SoloTraining({
  username,
  onMenu,
}: {
  username: string
  onMenu: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])

  return (
    <main className="match-screen" id="main">
      <button className="match-link match-back" onClick={onMenu}>
        ← Главное меню
      </button>
      <header className="match-header">
        <h1 ref={heading} tabIndex={-1}>
          Тренировка
        </h1>
      </header>
      <AlgorithmWorkspace draftKey={`snake-arena-training-draft-${username}`} />
    </main>
  )
}
