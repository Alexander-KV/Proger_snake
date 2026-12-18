import { useEffect, useRef } from 'react'
import AlgorithmWorkspace from './AlgorithmWorkspace'
import MatchPageHeader, { MatchBackButton } from '../matches/MatchPageHeader'
import './training.css'
export default function SoloTraining({
  username,
  onMenu,
}: {
  username: string
  onMenu: () => void
}) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus()
  }, [])
  return (
    <main id="main" className="match-screen">
      <MatchBackButton onBack={onMenu} />
      <MatchPageHeader headingRef={title} title="Тренировка" />
      <AlgorithmWorkspace username={username} />
    </main>
  )
}
