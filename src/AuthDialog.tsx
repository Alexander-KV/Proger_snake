import { useEffect, useRef, useState } from 'react'

export type AccountRole = 'organizer' | 'team'
export type Account = { username: string; name: string; role: AccountRole }
export type AuthMode =
  'login' | 'register' | 'register-team' | 'register-organizer' | 'required'

type Props = {
  mode: AuthMode
  onClose: () => void
  onMode: (mode: Props['mode']) => void
  onSuccess: (account: Account) => void
}

export default function AuthDialog({
  mode,
  onClose,
  onMode,
  onSuccess,
}: Props) {
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const isRegistration =
    mode === 'register-team' || mode === 'register-organizer'
  const isOrganizer = mode === 'register-organizer'
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const errors = {
    username: !username
      ? 'Введите username.'
      : !/^[A-Za-z0-9_]{1,15}$/.test(username)
        ? 'До 15 английских букв, цифр или знаков подчёркивания, без пробелов.'
        : '',
    name: !name.trim()
      ? isOrganizer
        ? 'Введите имя организатора.'
        : 'Введите название команды.'
      : !/^[A-Za-zА-Яа-яЁё0-9_ ]{1,15}$/.test(name.trim())
        ? 'До 15 русских или английских букв, цифр, пробелов и знаков подчёркивания.'
        : '',
    password: !password
      ? 'Введите пароль.'
      : isRegistration && password.length < 4
        ? 'Не менее 4 символов.'
        : '',
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = isRegistration
      ? (['username', 'name', 'password'] as const)
      : (['username', 'password'] as const)
    setTouched(Object.fromEntries(fields.map((field) => [field, true])))
    const first = fields.find((field) => errors[field])
    if (first) {
      document.getElementById(`auth-${first}`)?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const response = await fetch(
        `/api/auth/${isRegistration ? 'register' : 'login'}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            password,
            ...(isRegistration && {
              name: name.trim(),
              role: isOrganizer ? 'organizer' : 'team',
            }),
          }),
        },
      )
      if (!response.ok) {
        if (response.status === 409) {
          setError('Этот username уже занят.')
          document.getElementById('auth-username')?.focus()
        } else if (response.status === 401)
          setError('Неверный username или пароль.')
        else if (response.status === 429)
          setError('Слишком много попыток. Попробуйте через минуту.')
        else setError('Не удалось выполнить запрос. Попробуйте ещё раз.')
        return
      }
      onSuccess((await response.json()) as Account)
    } catch {
      setError('Не удалось связаться с сервером.')
    } finally {
      setBusy(false)
    }
  }

  function field(
    id: keyof typeof errors,
    label: string,
    value: string,
    change: (value: string) => void,
    hint: string,
    type = 'text',
  ) {
    const invalid = Boolean(touched[id] && errors[id])
    const showMessage = invalid || isRegistration
    return (
      <div className="auth-field">
        <label htmlFor={`auth-${id}`}>{label}</label>
        <input
          id={`auth-${id}`}
          type={type}
          value={value}
          onChange={(event) => {
            change(event.target.value)
            if (id === 'username')
              setTouched((current) => ({
                ...current,
                username: true,
              }))
          }}
          onBlur={() =>
            setTouched((current) => ({
              ...current,
              [id]: true,
            }))
          }
          aria-invalid={invalid}
          aria-describedby={showMessage ? `hint-${id}` : undefined}
          autoComplete={
            id === 'password'
              ? isRegistration
                ? 'new-password'
                : 'current-password'
              : id === 'username'
                ? 'username'
                : 'off'
          }
        />
        {showMessage && (
          <small id={`hint-${id}`} className={invalid ? 'field-error' : ''}>
            {invalid ? errors[id] : hint}
          </small>
        )}
      </div>
    )
  }

  return (
    <dialog
      ref={dialog}
      className="auth-dialog"
      aria-labelledby="auth-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose()
      }}
    >
      <div className="auth-dialog-header">
        <h2 id="auth-title">
          {mode === 'required'
            ? 'Вход в Snake Arena'
            : mode === 'login'
              ? 'Вход'
              : mode === 'register-organizer'
                ? 'Регистрация организатора'
                : mode === 'register-team'
                  ? 'Регистрация команды'
                  : 'Регистрация'}
        </h2>
        <button
          type="button"
          className="dialog-close"
          onClick={onClose}
          aria-label="Закрыть"
        >
          ×
        </button>
      </div>
      {mode === 'required' ? (
        <>
          <p>Чтобы открыть этот раздел, войдите или зарегистрируйтесь.</p>
          <div className="auth-actions">
            <button className="auth-primary" onClick={() => onMode('register')}>
              Зарегистрироваться
            </button>
            <button onClick={() => onMode('login')}>Войти</button>
          </div>
        </>
      ) : mode === 'register' ? (
        <div className="auth-role-options">
          <button
            className="auth-primary"
            onClick={() => onMode('register-organizer')}
          >
            Зарегистрировать организатора
          </button>
          <button
            className="auth-primary"
            onClick={() => onMode('register-team')}
          >
            Зарегистрировать команду
          </button>
          <button className="auth-switch" onClick={() => onMode('login')}>
            Уже есть аккаунт? Войти
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          {field(
            'username',
            'Логин',
            username,
            setUsername,
            'Уникальное имя для входа: до 15 английских букв, цифр и _.',
          )}
          {isRegistration &&
            field(
              'name',
              isOrganizer ? 'Имя организатора' : 'Название команды',
              name,
              setName,
              'Отображается другим: до 15 русских или английских букв, цифр, пробелов и _.',
            )}
          {field(
            'password',
            'Пароль',
            password,
            setPassword,
            'Не менее 4 символов.',
            'password',
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <button className="auth-primary" disabled={busy}>
            {busy
              ? 'Подождите…'
              : mode === 'login'
                ? 'Войти'
                : 'Зарегистрироваться'}
          </button>
          <button
            className="auth-switch"
            type="button"
            disabled={busy}
            onClick={() => onMode(mode === 'login' ? 'register' : 'login')}
          >
            {mode === 'login'
              ? 'Нет аккаунта? Зарегистрироваться'
              : 'Уже есть аккаунт? Войти'}
          </button>
          {isRegistration && (
            <button
              type="button"
              className="auth-switch"
              disabled={busy}
              onClick={() => onMode('register')}
            >
              ← Выбрать другую роль
            </button>
          )}
        </form>
      )}
    </dialog>
  )
}
