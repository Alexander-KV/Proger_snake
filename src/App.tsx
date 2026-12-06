import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import AuthDialog, {
  type Account,
  type AccountRole,
  type AuthMode,
} from './AuthDialog'
import MatchScreen from './matches/MatchScreen'
import {
  getRoute,
  isPresentationRoute,
  openRoute,
  watchRoute,
  type MatchRoute,
} from './routes'
import './App.css'

const SoloTraining = lazy(() => import('./training/SoloTraining'))
const MatchPresentation = lazy(() => import('./matches/MatchPresentation'))

const sections: {
  title: string
  description: string
  route?: MatchRoute | 'training'
  detail?: string
  public?: boolean
  role?: AccountRole
}[] = [
  {
    title: 'Создать матч',
    description: 'Задай условия и собери команды.',
    route: 'new',
    role: 'organizer',
  },
  {
    title: 'Матчи',
    description: 'Найди матч и присоединяйся.',
    route: 'list',
  },
  {
    title: 'Тренировка',
    description: 'Проверь алгоритм против ботов.',
    route: 'training',
    role: 'team',
  },
  {
    title: 'Команды',
    description: 'Объединяйся, чтобы побеждать.',
    role: 'team',
    detail:
      'Ваша учётная запись представляет команду. Редактор алгоритма открывается в лобби во время подготовки.',
  },
  {
    title: 'Правила',
    public: true,
    description: 'Узнай, как устроено соревнование.',
    detail:
      'Ваша змейка получает направление от Python-алгоритма. Все змейки двигаются одновременно, собирают еду и избегают столкновений.',
  },
]

function ArenaVisual() {
  return (
    <div className="arena-visual" aria-hidden="true">
      <div className="arena-haze" />
      <div className="arena-plane">
        <svg viewBox="0 0 640 520" fill="none">
          <defs>
            <pattern
              id="grid"
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 32 0 H 0 V 32"
                stroke="currentColor"
                strokeWidth="0.7"
              />
            </pattern>
          </defs>
          <rect
            width="640"
            height="520"
            fill="url(#grid)"
            className="arena-grid"
          />
          <path
            className="snake snake-dark"
            pathLength="100"
            d="M64 352 V224 H288 V416 H544 V352 Z"
          />
          <path
            className="snake snake-red"
            pathLength="100"
            d="M64 416 V288 H224 V128 H416 V320 H544 V448 H224 V416 Z"
          />
          <g className="food">
            <rect x="311" y="279" width="18" height="18" />
          </g>
        </svg>
      </div>
    </div>
  )
}

function App() {
  const route = useSyncExternalStore(watchRoute, getRoute)
  if (isPresentationRoute(route)) {
    const id = Number(route.split('/')[2])
    return (
      <Suspense
        fallback={<main className="match-screen">Открываем трансляцию…</main>}
      >
        <MatchPresentation key={id} matchId={id} />
      </Suspense>
    )
  }
  return <OrganizerApp route={route} />
}

function OrganizerApp({ route }: { route: MatchRoute | 'training' | null }) {
  const [account, setAccount] = useState<Account | null>(null)
  const [authMode, setAuthMode] = useState<AuthMode | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  useEffect(() => {
    fetch('/api/auth/me')
      .then(async (response) => {
        if (response.ok) setAccount(await response.json())
      })
      .catch(() => {})
      .finally(() => setSessionLoading(false))
  }, [])
  const [activeSection, setActiveSection] = useState<number | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const selected = activeSection === null ? null : sections[activeSection]

  function openSection(index: number) {
    const section = sections[index]
    if (sessionLoading && !section.public) return
    const requiresAuth = !account && !section.public
    if (requiresAuth) setAuthMode('required')
    if (section.route && (!requiresAuth || section.route === 'training')) {
      setActiveSection(null)
      openRoute(section.route)
      return
    }
    if (requiresAuth) return
    setActiveSection(index)
    requestAnimationFrame(() => headingRef.current?.focus())
  }

  const logoutDialog = useRef<HTMLDialogElement>(null)
  const loginButton = useRef<HTMLButtonElement>(null)
  const [logoutPending, setLogoutPending] = useState(false)
  const [logoutError, setLogoutError] = useState(false)

  async function confirmLogout() {
    setLogoutPending(true)
    setLogoutError(false)
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) {
        setLogoutError(true)
        return
      }
      logoutDialog.current?.close()
      setAccount(null)
      openRoute(null)
      setActiveSection(null)
      requestAnimationFrame(() => loginButton.current?.focus())
    } catch {
      setLogoutError(true)
    } finally {
      setLogoutPending(false)
    }
  }

  const deniedRoute =
    route === 'new' && account?.role === 'team'
      ? 'Создавать матчи может только организатор.'
      : route === 'training' && account?.role === 'organizer'
        ? 'Тренировка доступна командам.'
        : null

  function returnToMenu() {
    const menuRoute = typeof route === 'number' ? 'list' : route
    const previous =
      menuRoute === null
        ? activeSection
        : sections.findIndex((section) => section.route === menuRoute)
    openRoute(null)
    setActiveSection(null)
    requestAnimationFrame(() => {
      if (previous !== null)
        buttonRefs.current[previous]?.focus({ preventScroll: true })
    })
  }

  return (
    <div className="app-shell">
      {authMode && (
        <AuthDialog
          key={authMode}
          mode={authMode}
          onClose={() => setAuthMode(null)}
          onMode={setAuthMode}
          onSuccess={(value) => {
            setAccount(value)
            setAuthMode(null)
          }}
        />
      )}
      <header className="site-header flex items-center justify-between">
        <a
          className="brand flex items-center gap-3"
          href="#main"
          onClick={(event) => {
            event.preventDefault()
            returnToMenu()
            window.scrollTo(0, 0)
          }}
          aria-label="Snake Arena — к главному экрану"
        >
          <svg
            width="25"
            height="25"
            viewBox="0 0 25 25"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M3 21V4H14V12H22V21H11V13"
              stroke="currentColor"
              strokeWidth="3"
            />
          </svg>
          <span>
            SNAKE ARENA<span className="brand-dot text-accent">.</span>
          </span>
        </a>
        <div className="header-auth">
          {account ? (
            <>
              <span>
                {account.role === 'organizer' ? 'Организатор' : 'Команда'}{' '}
                {account.name}
              </span>
              <button
                onClick={() => {
                  setLogoutError(false)
                  logoutDialog.current?.showModal()
                }}
              >
                Выйти
              </button>
            </>
          ) : (
            <>
              <button ref={loginButton} onClick={() => setAuthMode('login')}>
                Войти
              </button>
              <button
                className="header-register"
                onClick={() => setAuthMode('register')}
              >
                Регистрация
              </button>
            </>
          )}
        </div>
      </header>

      <dialog
        ref={logoutDialog}
        className="auth-dialog"
        aria-labelledby="logout-title"
        onCancel={(event) => {
          if (logoutPending) event.preventDefault()
        }}
      >
        <h2 id="logout-title">Выйти из аккаунта?</h2>
        {logoutError && (
          <p className="field-error" role="alert">
            Не удалось выйти. Попробуйте ещё раз.
          </p>
        )}
        <div className="auth-actions">
          <button
            className="auth-secondary"
            disabled={logoutPending}
            onClick={confirmLogout}
          >
            {logoutPending ? 'Выходим…' : 'Выйти'}
          </button>
          <button
            autoFocus
            disabled={logoutPending}
            onClick={() => logoutDialog.current?.close()}
          >
            Отмена
          </button>
        </div>
      </dialog>

      {route !== null ? (
        account ? (
          deniedRoute ? (
            <main className="match-screen" id="main">
              <button className="match-link match-back" onClick={returnToMenu}>
                ← Главное меню
              </button>
              <p role="alert">{deniedRoute}</p>
            </main>
          ) : route === 'training' ? (
            <Suspense
              fallback={
                <main className="match-screen" id="main">
                  <p role="status">Загружаем тренировку…</p>
                </main>
              }
            >
              <SoloTraining
                key={account.username}
                username={account.username}
                onMenu={returnToMenu}
              />
            </Suspense>
          ) : (
            <MatchScreen
              route={route}
              accountRole={account.role}
              onExpired={() => {
                setAccount(null)
                setAuthMode('login')
              }}
              onMenu={returnToMenu}
            />
          )
        ) : (
          <main className="match-screen" id="main">
            {route === 'training' && (
              <button className="match-link match-back" onClick={returnToMenu}>
                ← Главное меню
              </button>
            )}
            <p role="status">
              {sessionLoading
                ? 'Проверяем сессию…'
                : route === 'training'
                  ? 'Войдите, чтобы открыть тренировку.'
                  : 'Войдите, чтобы открыть матчи.'}
            </p>
            {!sessionLoading && (
              <button
                className="match-button is-primary"
                onClick={() => setAuthMode('required')}
              >
                Войти или зарегистрироваться
              </button>
            )}
          </main>
        )
      ) : (
        <main id="main" className="main-layout">
          <section className="hero" aria-labelledby="hero-title">
            <div className="hero-copy">
              <h1 id="hero-title">
                SNAKE
                <br />
                <span>ARENA</span>
                <span className="title-dot">.</span>
              </h1>
              <p className="hero-slogan">
                Твой код. Твоя стратегия.
                <br />
                <span>Твоя арена.</span>
              </p>
            </div>
            <ArenaVisual />
          </section>

          <section className="control-panel" aria-label="Управление ареной">
            {selected ? (
              <div className="placeholder">
                <h2 ref={headingRef} tabIndex={-1}>
                  {selected.title}
                </h2>
                <div className="fading-line" />
                <p className="placeholder-copy">{selected.detail}</p>
                {selected.public && (
                  <p className="placeholder-copy">
                    Обычная еда даёт 10 очков, золотая — 30. Вода замедляет
                    движение, яд уменьшает длину, а щит защищает от обоих
                    эффектов. В Survival побеждает последняя выжившая змейка. В
                    Score Attack победителя определяют по очкам всех команд.
                  </p>
                )}
                <button
                  className="fill-button back-button"
                  onClick={returnToMenu}
                >
                  <span>← Главное меню</span>
                </button>
              </div>
            ) : (
              <>
                <h2 className="panel-heading">Главное меню</h2>
                <nav aria-label="Главное меню">
                  {sections.map(
                    (section, index) =>
                      (!account ||
                        !section.role ||
                        account.role === section.role) && (
                        <button
                          key={section.title}
                          ref={(element) => {
                            buttonRefs.current[index] = element
                          }}
                          className={`menu-button fill-button ${index === 0 ? 'primary-button' : ''}`}
                          disabled={sessionLoading && !section.public}
                          onClick={() => openSection(index)}
                        >
                          <span className="menu-number">0{index + 1}</span>
                          <span className="menu-copy">
                            <span className="menu-title">{section.title}</span>
                            <span className="menu-description">
                              {section.route === 'list' &&
                              account?.role === 'organizer'
                                ? 'Открой лобби и следи за ходом матча.'
                                : section.description}
                            </span>
                          </span>
                          <span className="menu-arrow" aria-hidden="true">
                            ↗
                          </span>
                        </button>
                      ),
                  )}
                </nav>
              </>
            )}
          </section>
        </main>
      )}
    </div>
  )
}

export default App
