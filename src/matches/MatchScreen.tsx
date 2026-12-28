import { useEffect, useRef, useState } from 'react'
import type { AccountRole } from '../AuthDialog'
import CreateMatch from './CreateMatch'
import MatchList from './MatchList'
import MatchLobby from './MatchLobby'
import MatchPageHeader, { MatchBackButton } from './MatchPageHeader'
import { getMatchRoute, openMatchRoute, type MatchRoute } from './routes'
import { MatchSocket, type Connection } from './socket'
import './matches.css'

export default function MatchScreen({
  route,
  role,
  onExpired,
  onMenu,
}: {
  route: Exclude<MatchRoute, 'maps' | 'training' | 'rules'>
  role: AccountRole
  onExpired: () => void
  onMenu: () => void
}) {
  const [connection, setConnection] = useState<Connection>('connecting')
  const [socket] = useState(() => new MatchSocket(setConnection, onExpired))
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    socket.open()
    return () => socket.close()
  }, [socket])
  useEffect(() => {
    heading.current?.focus()
  }, [route])

  const online = connection === 'online'
  const creating = route === 'new' || route === 'new-from-list'
  const invitation = typeof route === 'string' && route.endsWith('?invite')
  const screen = typeof route === 'string' && route.endsWith('?screen')
  const matchId = screen
    ? Number.parseInt(route, 10)
    : invitation
      ? Number(route.slice(0, -'?invite'.length))
      : Number(route)
  const lobby = Number.isSafeInteger(matchId)
  const backToList = lobby || route === 'new-from-list'
  const previous = backToList ? () => openMatchRoute('list') : onMenu
  function navigate(target: MatchRoute) {
    if (getMatchRoute() === route) openMatchRoute(target)
  }
  return (
    <main className="match-screen" id="main">
      {(!lobby || role !== 'participant') && (
        <MatchBackButton
          onBack={previous}
          label={backToList ? 'Список матчей' : undefined}
        />
      )}
      {!lobby && (
        <MatchPageHeader
          title={creating ? 'Создать матч' : 'Матчи'}
          headingRef={heading}
        />
      )}
      {!online && (
        <div className="match-connection">
          <p role="status">
            {connection === 'offline'
              ? 'Связь прервана. Восстанавливаем подключение…'
              : 'Подключаемся к серверу…'}
          </p>
          {connection === 'offline' && (
            <button className="match-link" onClick={() => socket.reconnect()}>
              Повторить подключение
            </button>
          )}
        </div>
      )}
      {creating && role !== 'organizer' ? (
        <p>Создавать матчи могут только организаторы.</p>
      ) : creating ? (
        <CreateMatch
          socket={socket}
          online={online}
          onCreated={navigate}
          onCancel={previous}
        />
      ) : route === 'list' ? (
        <MatchList
          role={role}
          socket={socket}
          online={online}
          onOpen={navigate}
          onCreate={() => navigate('new-from-list')}
          onTraining={() => navigate('training')}
        />
      ) : (
        <MatchLobby
          key={route}
          socket={socket}
          online={online}
          matchId={matchId}
          screen={screen}
          showInlineBack={role === 'participant' && !screen}
          canJoinByInvite={invitation && role === 'participant'}
          onBack={() => navigate('list')}
        />
      )}
    </main>
  )
}
