import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import AuthDialog, { type Team } from './AuthDialog'
import MyMaps from './maps/MapLibrary'
import MatchScreen from './matches/MatchScreen'
import {
  getMatchRoute,
  openMatchRoute,
  watchMatchRoute,
} from './matches/routes'
import './App.css'

const SoloTraining = lazy(() => import('./training/SoloTraining'))
const sections = [
  {
    title: 'Создать матч',
    description: 'Задай условия и собери команды.',
  },
  {
    title: 'Матчи',
    description: 'Найди матч для игры или просмотра.',
  },
  {
    title: 'Мои карты',
    description: 'Создавай карты для своих матчей.',
  },
  {
    title: 'Команды',
    description: 'Объединяйся, чтобы побеждать.',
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
  { title: 'Тренировка', description: 'Проверь алгоритм на карте с ботами.' },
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
  const [team, setTeam] = useState<Team | null>(null)
  const [authMode, setAuthMode] = useState<
    'login' | 'register' | 'required' | null
  >(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const matchRoute = useSyncExternalStore(watchMatchRoute, getMatchRoute)
  useEffect(() => {
    fetch('/api/auth/me')
      .then(async (response) => {
        if (response.ok) setTeam(await response.json())
      })
      .catch(() => {})
      .finally(() => setSessionLoading(false))
  }, [])
  const [activeSection, setActiveSection] = useState<number | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const selected = activeSection === null ? null : sections[activeSection]

  const visibleSections = sections
    .map((section, index) => ({ section, index }))
    .filter(
      ({ index }) =>
        !(
          (team?.role === 'participant' && index === 0) ||
          (team?.role !== 'organizer' && index === 2) ||
          (team?.role === 'organizer' && (index === 3 || index === 5))
        ),
    )

  function openSection(index: number) {
    if (sessionLoading) return
    if (!team && !sections[index].public) {
      setAuthMode('required')
      return
    }
    if (index === 5) {
      setActiveSection(null)
      openMatchRoute('training')
      return
    }
    if (index <= 2) {
      setActiveSection(null)
      openMatchRoute(index === 0 ? 'new' : index === 1 ? 'list' : 'maps')
      return
    }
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
      setTeam(null)
      openMatchRoute(null)
      setActiveSection(null)
      requestAnimationFrame(() => loginButton.current?.focus())
    } catch {
      setLogoutError(true)
    } finally {
      setLogoutPending(false)
    }
  }

  function returnToMenu() {
    const previous =
      matchRoute === 'training'
        ? 5
        : matchRoute === 'new'
          ? 0
          : matchRoute === 'maps'
            ? 2
            : matchRoute !== null
              ? 1
              : activeSection
    openMatchRoute(null)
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
            setTeam(value)
            setAuthMode(null)
          }}
        />
      )}
      <header className="site-header flex items-center justify-between">
        <a
          className="brand flex items-center gap-3"
          href={window.location.pathname + window.location.search}
          onClick={(event) => {
            if (
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return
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
          {team ? (
            <>
              <span>
                {team.role === 'organizer' ? 'Организатор' : 'Команда'}{' '}
                {team.name}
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

      {matchRoute === 'maps' ? (
        team?.role === 'organizer' ? (
          <MyMaps key={team.username} onMenu={returnToMenu} />
        ) : (
          <main id="main" className="match-screen">
            <p role="status">
              {sessionLoading
                ? 'Проверяем сессию…'
                : 'Мои карты доступны организатору.'}
            </p>
            <button
              type="button"
              className="match-button"
              onClick={returnToMenu}
            >
              ← Главное меню
            </button>
          </main>
        )
      ) : matchRoute !== null ? (
        team ? (
          matchRoute === 'training' ? (
            team.role !== 'participant' ? (
              <main id="main" className="match-screen">
                <p>Тренировка доступна только командам.</p>
                <button className="match-link" onClick={returnToMenu}>
                  ← Главное меню
                </button>
              </main>
            ) : (
              <Suspense fallback={<p role="status">Загружаем тренировку…</p>}>
                <SoloTraining
                  key={team.username}
                  username={team.username}
                  onMenu={returnToMenu}
                />
              </Suspense>
            )
          ) : (
            <MatchScreen
              route={matchRoute}
              role={team.role}
              onExpired={() => {
                setTeam(null)
                setAuthMode('login')
              }}
              onMenu={returnToMenu}
            />
          )
        ) : (
          <main className="match-screen" id="main">
            <p role="status">
              {sessionLoading
                ? 'Проверяем сессию…'
                : matchRoute === 'training'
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
                    эффектов. В Survival побеждает последняя выжившая змейка или
                    лидер среди выживших по лимиту тактов. В Score Attack
                    учитываются очки всех команд, включая выбывшие.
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
                  {visibleSections.map(({ section, index }, position) => (
                    <button
                      key={section.title}
                      ref={(element) => {
                        buttonRefs.current[index] = element
                      }}
                      className={`menu-button fill-button ${index === 0 ? 'primary-button' : ''}`}
                      onClick={() => openSection(index)}
                    >
                      <span className="menu-number">0{position + 1}</span>
                      <span className="menu-copy">
                        <span className="menu-title">{section.title}</span>
                        <span className="menu-description">
                          {section.description}
                        </span>
                      </span>
                      <span className="menu-arrow" aria-hidden="true">
                        ↗
                      </span>
                    </button>
                  ))}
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
