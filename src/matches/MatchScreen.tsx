import { useEffect, useRef, useState } from 'react'
import type { AccountRole } from '../AuthDialog'
import CreateMatch from './CreateMatch'
import MatchList from './MatchList'
import MatchRename from './MatchRename'
import MatchStatus from './MatchStatus'
import { matchTitle } from './title'
import MatchLobby from './MatchLobby'
import MatchPageHeader, { MatchBackButton } from './MatchPageHeader'
import { getMatchRoute, openMatchRoute, type MatchRoute } from './routes'
import {
  MatchSocket,
  type Connection,
  type MatchLobbyData,
  type MatchRole,
} from './socket'
import './matches.css'

const matchRoles: Record<MatchRole, string> = {
  spectator: 'Наблюдатель',
  participant: 'Участник',
  organizer: 'Организатор',
}

export default function MatchScreen({
  route,
  role,
  onExpired,
  onMenu,
}: {
  route: Exclude<MatchRoute, 'maps' | 'training'>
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
  const title = creating
    ? 'Создать матч'
    : route === 'list'
      ? 'Матчи'
      : matchTitle({ id: matchId, name: null })
  const backToList = lobby || route === 'new-from-list'
  const previous = backToList ? () => openMatchRoute('list') : onMenu
  function navigate(target: MatchRoute) {
    if (getMatchRoute() === route) openMatchRoute(target)
  }
  function renderHeader(match?: MatchLobbyData) {
    return (
      <>
        <MatchPageHeader
          title={match ? matchTitle(match) : title}
          headingRef={heading}
        >
          {match && (
            <div className="match-header-details">
              <p className="match-role">{matchRoles[match.my_role]}</p>
              <div>
                <MatchStatus
                  match={match}
                  full={match.participant_count >= match.capacity}
                />
              </div>
              <p className="match-muted">
                Организатор матча · {match.organizer.name}
              </p>
              {match.my_role === 'organizer' && (
                <MatchRename
                  key={match.id}
                  match={match}
                  socket={socket}
                  online={online}
                />
              )}
            </div>
          )}
        </MatchPageHeader>
        {connection !== 'online' && (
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
      </>
    )
  }

  return (
    <main className="match-screen" id="main">
      <MatchBackButton
        onBack={previous}
        label={backToList ? 'Список матчей' : undefined}
      />
      {!lobby && renderHeader()}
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
          canJoinByInvite={invitation && role === 'participant'}
          renderHeader={renderHeader}
          onBack={() => navigate('list')}
        />
      )}
    </main>
  )
}
