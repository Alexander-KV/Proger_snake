import { useEffect, useRef } from 'react'
import AlgorithmWorkspace from './AlgorithmWorkspace'
import { MatchBackButton } from '../matches/MatchPageHeader'
import './training.css'
export default function SoloTraining({
  teamId,
  username,
  onMenu,
}: {
  teamId: number
  username: string
  onMenu: () => void
}) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus()
  }, [])
  return (
    <main id="main" className="match-screen solo-training">
      <MatchBackButton onBack={onMenu} />
      <header className="match-setup-panel">
        <h1 ref={title} tabIndex={-1}>
          Тренировка
        </h1>
      </header>
      <AlgorithmWorkspace teamId={teamId} username={username} />
    </main>
  )
}
