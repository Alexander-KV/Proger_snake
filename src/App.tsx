import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import AuthDialog, { type Team } from './AuthDialog'
import menuMusic from './assets/veil-of-serenity.mp3'
import MyMaps from './maps/MapLibrary'
import SoundMenu from './SoundMenu'
import { RulesTabs } from './matches/MatchGuide'
import MatchScreen from './matches/MatchScreen'
import {
  getMatchRoute,
  openMatchRoute,
  watchMatchRoute,
} from './matches/routes'
import useMenuAudio, { menuTransitionDuration } from './useMenuAudio'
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
  const [pendingSection, setPendingSection] = useState<number | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const matchRoute = useSyncExternalStore(watchMatchRoute, getMatchRoute)
  const [activeSection, setActiveSection] = useState<number | null>(null)
  const [transition, setTransition] = useState<'section' | 'menu' | null>(null)
  const pendingNavigation = useRef<number>(undefined)
  const isMainMenu = matchRoute === null && activeSection === null
  const {
    musicRef,
    musicVolume,
    effectsVolume,
    changeMusic,
    changeEffects,
    playHover,
  } = useMenuAudio(transition === 'menu' || (transition === null && isMainMenu))
  useEffect(() => {
    fetch('/api/auth/me')
      .then(async (response) => {
        if (response.ok) setTeam(await response.json())
      })
      .catch(() => {})
      .finally(() => setSessionLoading(false))
  }, [])
  useEffect(() => {
    if (!transition) return
    const timer = window.setTimeout(
      () => setTransition(null),
      menuTransitionDuration,
    )
    return () => window.clearTimeout(timer)
  }, [transition])
  useEffect(() => {
    return () => window.clearTimeout(pendingNavigation.current)
  }, [])

  const headingRef = useRef<HTMLHeadingElement>(null)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const selected = activeSection === null ? null : sections[activeSection]
  const suggestedRole =
    pendingSection === 0 ||
    matchRoute === 'new' ||
    matchRoute === 'new-from-list'
      ? 'organizer'
      : pendingSection === 3 ||
          pendingSection === 5 ||
          matchRoute === 'training'
        ? 'participant'
        : undefined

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
    if (sessionLoading || transition) return
    if (!team && !sections[index].public) {
      setPendingSection(index)
      setAuthMode('required')
      return
    }
    animateMenuTransition('section', () => {
      if (getMatchRoute() === null) showSection(index)
    })
  }

  function showSection(index: number) {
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

  function cancelMenuTransition() {
    window.clearTimeout(pendingNavigation.current)
    pendingNavigation.current = undefined
    setTransition(null)
  }

  function animateMenuTransition(
    direction: 'section' | 'menu',
    navigate: () => void,
  ) {
    cancelMenuTransition()
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      navigate()
      return
    }
    setTransition(direction)
    pendingNavigation.current = window.setTimeout(() => {
      pendingNavigation.current = undefined
      navigate()
    }, menuTransitionDuration / 4)
  }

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
      cancelMenuTransition()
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
    navigateToMenu(false)
  }

  function navigateToMenu(scrollToTop: boolean) {
    if (transition === 'menu') return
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
    const showMenu = () => {
      openMatchRoute(null)
      setActiveSection(null)
      if (scrollToTop) window.scrollTo(0, 0)
      requestAnimationFrame(() => {
        if (previous !== null)
          buttonRefs.current[previous]?.focus({ preventScroll: true })
      })
    }
    if (isMainMenu) {
      cancelMenuTransition()
      showMenu()
      return
    }
    animateMenuTransition('menu', showMenu)
  }

  return (
    <div className="app-shell">
      <audio ref={musicRef} src={menuMusic} preload="none" loop />
      {transition && (
        <div
          key={transition}
          className="menu-blink"
          style={{ animationDuration: `${menuTransitionDuration}ms` }}
          aria-hidden="true"
        />
      )}
      {authMode && (
        <AuthDialog
          key={authMode}
          mode={authMode}
          suggestedRole={suggestedRole}
          destination={
            pendingSection === null ? undefined : sections[pendingSection].title
          }
          onClose={() => {
            setAuthMode(null)
            setPendingSection(null)
            if (pendingSection !== null) {
              requestAnimationFrame(() =>
                buttonRefs.current[pendingSection]?.focus(),
              )
            }
          }}
          onMode={setAuthMode}
          onSuccess={(value) => {
            setTeam(value)
            setAuthMode(null)
            setPendingSection(null)
            if (
              pendingSection !== null &&
              (pendingSection !== 3 || value.role === 'participant')
            ) {
              showSection(pendingSection)
            }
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
            navigateToMenu(true)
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
        <div className="header-controls">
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
          <SoundMenu
            musicVolume={musicVolume}
            effectsVolume={effectsVolume}
            changeMusic={changeMusic}
            changeEffects={changeEffects}
          />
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
                  teamId={team.id}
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
                {selected.public ? (
                  <RulesTabs />
                ) : (
                  <p className="placeholder-copy">{selected.detail}</p>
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
                      onPointerEnter={(event) => {
                        if (event.pointerType !== 'touch') playHover()
                      }}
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
