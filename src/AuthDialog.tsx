import ModalDialog from './components/ModalDialog'
import { closeModal } from './components/modalMotion'
import { useEffect, useRef, useState } from 'react'

export type AccountRole = 'participant' | 'organizer'
export type Team = {
  id: number
  username: string
  name: string
  role: AccountRole
  photo_url?: string
}

const roles = [
  { value: 'participant', label: 'Команда' },
  { value: 'organizer', label: 'Организатор' },
] as const
type Props = {
  mode: 'login' | 'register' | 'required'
  suggestedRole?: AccountRole
  destination?: string
  onClose: () => void
  onMode: (mode: Props['mode']) => void
  onSuccess: (team: Team) => void
}

export default function AuthDialog({
  mode,
  suggestedRole,
  destination,
  onClose,
  onMode,
  onSuccess,
}: Props) {
  const [role, setRole] = useState<AccountRole | undefined>(suggestedRole)
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const authenticated = useRef(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const errors = {
    role: role ? '' : 'Выберите роль.',
    username: !username
      ? 'Введите имя для входа.'
      : !/^[A-Za-z0-9_]{1,30}$/.test(username)
        ? 'До 30 английских букв, цифр или знаков подчёркивания, без пробелов.'
        : '',
    name: !name.trim()
      ? 'Введите название.'
      : !/^[A-Za-zА-Яа-яЁё0-9_ ]{1,50}$/.test(name.trim())
        ? 'До 50 русских или английских букв, цифр, пробелов и знаков подчёркивания.'
        : '',
    password: !password
      ? 'Введите пароль.'
      : mode === 'register' && password.length < 4
        ? 'Не менее 4 символов.'
        : '',
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields =
      mode === 'register'
        ? (['role', 'username', 'name', 'password'] as const)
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
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'register'
            ? { username, name: name.trim(), password, role }
            : { username, password },
        ),
      })
      if (!response.ok) {
        if (response.status === 409) {
          setError('Это имя для входа уже занято.')
          document.getElementById('auth-username')?.focus()
        } else if (response.status === 401)
          setError('Неверное имя для входа или пароль.')
        else if (response.status === 429)
          setError('Слишком много попыток. Попробуйте через минуту.')
        else setError('Не удалось выполнить запрос. Попробуйте ещё раз.')
        return
      }
      const team = (await response.json()) as Team
      authenticated.current = true
      await closeModal(dialog.current)
      onSuccess(team)
    } catch {
      setError('Не удалось связаться с сервером.')
    } finally {
      setBusy(false)
    }
  }

  function field(
    id: Exclude<keyof typeof errors, 'role'>,
    label: string,
    value: string,
    change: (value: string) => void,
    hint: string,
    type = 'text',
  ) {
    const invalid = Boolean(touched[id] && errors[id])
    const showMessage = invalid || mode === 'register'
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
              ? mode === 'register'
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
    <ModalDialog
      ref={dialog}
      heading={
        mode === 'required'
          ? 'Войдите, чтобы продолжить'
          : mode === 'login'
            ? 'Вход'
            : 'Регистрация'
      }
      onClose={() => {
        if (!authenticated.current) onClose()
      }}
      busy={busy}
      footer={
        mode === 'required' ? (
          <>
            <button className="auth-primary" onClick={() => onMode('login')}>
              Войти
            </button>
            <button
              className="auth-secondary"
              onClick={() => onMode('register')}
            >
              Зарегистрироваться
            </button>
          </>
        ) : (
          <>
            {' '}
            <button
              type="submit"
              form="auth-dialog-form"
              className="auth-primary"
              disabled={busy}
            >
              {busy
                ? 'Подождите…'
                : mode === 'login'
                  ? 'Войти'
                  : 'Зарегистрироваться'}
            </button>
            <button
              className="auth-switch"
              type="button"
              onClick={() => onMode(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login'
                ? 'Нет аккаунта? Зарегистрироваться'
                : 'Уже есть аккаунт? Войти'}
            </button>
          </>
        )
      }
    >
      {mode === 'required' ? (
        <>
          <p>
            {destination
              ? `После входа откроется раздел «${destination}».`
              : 'Войдите в свой аккаунт или зарегистрируйтесь.'}
          </p>
          {suggestedRole && (
            <p className="auth-role-hint">
              {suggestedRole === 'participant'
                ? 'Для этого раздела нужен аккаунт команды.'
                : 'Для этого раздела нужен аккаунт организатора.'}
            </p>
          )}
        </>
      ) : (
        <form id="auth-dialog-form" onSubmit={submit} noValidate>
          {mode === 'register' && (
            <fieldset
              className="auth-role"
              aria-describedby={
                touched.role && errors.role ? 'hint-role' : undefined
              }
            >
              <legend>Роль аккаунта</legend>
              <div className="auth-role-options">
                {roles.map(({ value, label }, index) => (
                  <label key={value}>
                    <input
                      id={index === 0 ? 'auth-role' : undefined}
                      name="account-role"
                      type="radio"
                      value={value}
                      required
                      checked={role === value}
                      onChange={() => setRole(value)}
                      aria-invalid={Boolean(touched.role && errors.role)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              {role && (
                <small className="auth-role-hint">
                  {role === 'organizer'
                    ? 'Организатор создаёт карты и проводит матчи.'
                    : 'Команда пишет алгоритм, тренируется и участвует в матчах.'}
                </small>
              )}
              {touched.role && errors.role && (
                <small className="field-error" id="hint-role">
                  {errors.role}
                </small>
              )}
            </fieldset>
          )}
          {field(
            'username',
            'Имя для входа',
            username,
            setUsername,
            'До 30 английских букв, цифр и знаков подчёркивания.',
          )}
          {mode === 'register' &&
            field(
              'name',
              role === 'organizer' ? 'Имя организатора' : 'Название команды',
              name,
              setName,
              'Отображается другим: до 50 русских или английских букв, цифр, пробелов и _.',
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
        </form>
      )}
    </ModalDialog>
  )
}
