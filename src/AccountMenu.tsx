import { useEffect, useRef, useState } from 'react'
import AccountAvatar from './AccountAvatar'
import type { Team } from './AuthDialog'

type Props = {
  team: Team
  onMenu: () => void
  onProfile: () => void
  onSettings: () => void
  onLogout: () => void
}

export default function AccountMenu({
  team,
  onMenu,
  onProfile,
  onSettings,
  onLogout,
}: Props) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const role = team.role === 'organizer' ? 'Организатор' : 'Команда'

  useEffect(() => {
    if (!open) return
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        setOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [open])

  return (
    <div
      className="account-menu"
      ref={menu}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        setOpen(false)
        trigger.current?.focus()
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="account-trigger"
        aria-label={`Меню аккаунта: ${role}, ${team.name}`}
        aria-expanded={open}
        aria-controls="account-panel"
        onClick={() => setOpen(!open)}
      >
        <span className="account-identity">
          <span className="account-role">{role}</span>
          <span className="account-name">{team.name}</span>
        </span>
        <AccountAvatar photo={team.photo_url} />
        <span className="account-chevron" aria-hidden="true" />
      </button>

      <div className="account-panel" id="account-panel" hidden={!open}>
        {open && (
          <>
            <button
              type="button"
              className="account-action"
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                onMenu()
              }}
            >
              Главное меню
            </button>
            <button
              type="button"
              className="account-action"
              aria-haspopup="dialog"
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                onProfile()
              }}
            >
              Профиль
            </button>
            <button
              type="button"
              className="account-action"
              aria-haspopup="dialog"
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                onSettings()
              }}
            >
              Настройки
            </button>
            <button
              type="button"
              className="account-logout"
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                onLogout()
              }}
            >
              Выйти
            </button>
          </>
        )}
      </div>
    </div>
  )
}
