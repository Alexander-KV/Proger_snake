import ModalDialog from './components/ModalDialog'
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
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('account')
  const [name, setName] = useState(team.name)
  const [username, setUsername] = useState(team.username)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const changed = name.trim() !== team.name || username !== team.username

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!changed || busy) return
    setBusy(true)
    setSaved(false)
    setError('')
    try {
      const response = await fetch('/api/auth/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), username }),
      })
      if (!response.ok) {
        setError(
          response.status === 409
            ? 'Этот логин уже занят.'
            : response.status === 401
              ? 'Сессия истекла. Войдите снова, чтобы сохранить изменения.'
              : 'Не удалось сохранить изменения. Проверьте поля и попробуйте ещё раз.',
        )
        return
      }
      const updated: Team = await response.json()
      setName(updated.name)
      setUsername(updated.username)
      onSave(updated)
      setSaved(true)
    } catch {
      setError('Не удалось связаться с сервером.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalDialog
      ref={dialog}
      className="auth-dialog settings-dialog"
      aria-labelledby="settings-title"
      onClose={onClose}
      busy={busy}
      closeLabel="Закрыть настройки"
    >
      <div className="auth-dialog-header">
        <h2 id="settings-title">Настройки</h2>
      </div>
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
        <form
          onSubmit={save}
          onChange={() => {
            setSaved(false)
            setError('')
          }}
        >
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
              disabled={busy}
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
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
              maxLength={30}
              pattern="[A-Za-z0-9_]{1,30}"
              disabled={busy}
              aria-describedby="settings-username-hint"
            />
            <small id="settings-username-hint">
              До 30 английских букв, цифр и знаков подчёркивания. Для следующего
              входа используйте новый логин.
            </small>
          </div>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="settings-actions">
            <button
              type="submit"
              className="auth-primary"
              disabled={busy || !changed}
            >
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
            {saved && <span role="status">Изменения сохранены.</span>}
          </div>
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
