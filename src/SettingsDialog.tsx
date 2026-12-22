import ModalDialog from './components/ModalDialog'
import { useToast } from './components/useToast'
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from 'react'
import type { Team } from './AuthDialog'
import { SoundOptions } from './SoundMenu'

type Props = ComponentProps<typeof SoundOptions> & {
  team: Team
  onSave: (team: Team) => void
  onClose: () => void
}

const tabs = [
  { id: 'account', label: 'Аккаунт' },
  { id: 'sound', label: 'Звук' },
] as const

export default function SettingsDialog({
  team,
  onSave,
  onClose,
  ...levels
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const tabList = useRef<HTMLDivElement>(null)
  const usernameField = useRef<HTMLInputElement>(null)
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('account')
  const [name, setName] = useState(team.name)
  const [username, setUsername] = useState(team.username)
  const [busy, setBusy] = useState(false)
  const [identityLocked, setIdentityLocked] = useState(false)
  const [usernameTaken, setUsernameTaken] = useState(false)
  const notify = useToast()
  const changed = name.trim() !== team.name || username !== team.username

  useEffect(() => {
    dialog.current?.showModal()
    const request = new AbortController()
    fetch('/api/auth/me', { signal: request.signal })
      .then(async (response) => {
        if (response.ok && !request.signal.aborted) {
          const account = await response.json()
          if (!request.signal.aborted)
            setIdentityLocked(account.identity_locked === true)
        }
      })
      .catch(() => undefined)
    return () => request.abort()
  }, [])

  useEffect(() => {
    if (usernameTaken && !busy) usernameField.current?.focus()
  }, [busy, usernameTaken])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!changed || busy || identityLocked) return
    setBusy(true)
    setUsernameTaken(false)
    try {
      const response = await fetch('/api/auth/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), username }),
      })
      if (response.status === 423) {
        setIdentityLocked(true)
        return
      }
      if (response.status === 409) {
        setUsernameTaken(true)
        return
      }
      if (!response.ok) {
        notify(
          response.status === 401
            ? 'Сессия истекла. Войдите снова, чтобы сохранить изменения.'
            : 'Не удалось сохранить изменения. Проверьте поля и попробуйте ещё раз.',
          'error',
        )
        return
      }
      const updated: Team = await response.json()
      setName(updated.name)
      setUsername(updated.username)
      onSave(updated)
      notify('Изменения сохранены.', 'success')
    } catch {
      notify('Не удалось связаться с сервером.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalDialog
      ref={dialog}
      className="settings-dialog"
      heading="Настройки"
      onClose={onClose}
      busy={busy}
      closeLabel="Закрыть настройки"
      footer={
        tab === 'account' && (
          <>
            <button
              type="submit"
              form="settings-account-form"
              className="auth-primary"
              disabled={busy || identityLocked || !changed}
            >
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </>
        )
      }
    >
      <div
        ref={tabList}
        className="settings-tabs"
        role="tablist"
        aria-label="Настройки"
      >
        {tabs.map(({ id, label }, index) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`settings-tab-${id}`}
            aria-controls={`settings-panel-${id}`}
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                return
              event.preventDefault()
              const next = tabs[1 - index]
              setTab(next.id)
              tabList.current
                ?.querySelector<HTMLButtonElement>(`#settings-tab-${next.id}`)
                ?.focus()
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id="settings-panel-account"
        role="tabpanel"
        aria-labelledby="settings-tab-account"
        hidden={tab !== 'account'}
      >
        <form id="settings-account-form" onSubmit={save}>
          <div className="auth-field">
            <label htmlFor="settings-name">
              {team.role === 'participant'
                ? 'Название команды'
                : 'Имя организатора'}
            </label>
            <input
              id="settings-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={50}
              pattern="[A-Za-zА-Яа-яЁё0-9_ ]*[A-Za-zА-Яа-яЁё0-9_][A-Za-zА-Яа-яЁё0-9_ ]*"
              disabled={busy || identityLocked}
              aria-describedby="settings-name-hint"
            />
            <small id="settings-name-hint">
              До 50 русских или английских букв, цифр, пробелов и знаков
              подчёркивания.
            </small>
          </div>
          <div className="auth-field">
            <label htmlFor="settings-username">Логин</label>
            <input
              id="settings-username"
              ref={usernameField}
              value={username}
              onChange={(event) => {
                setUsername(event.target.value)
                setUsernameTaken(false)
              }}
              autoComplete="username"
              required
              maxLength={30}
              pattern="[A-Za-z0-9_]{1,30}"
              disabled={busy || identityLocked}
              aria-describedby="settings-username-hint"
              aria-invalid={usernameTaken}
            />
            <small
              id="settings-username-hint"
              className={usernameTaken ? 'field-error' : undefined}
              role={usernameTaken ? 'alert' : undefined}
            >
              {usernameTaken
                ? 'Этот логин уже занят.'
                : 'До 30 английских букв, цифр и знаков подчёркивания. Для следующего входа используйте новый логин.'}
            </small>
          </div>
          {identityLocked && (
            <p role="status">Имя и логин можно изменить после матча.</p>
          )}
        </form>
      </div>
      <div
        id="settings-panel-sound"
        role="tabpanel"
        aria-labelledby="settings-tab-sound"
        hidden={tab !== 'sound'}
      >
        <SoundOptions {...levels} />
      </div>
    </ModalDialog>
  )
}
