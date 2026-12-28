import ModalDialog from './components/ModalDialog'
import { closeModal } from './components/modalMotion'
import { useToast } from './components/useToast'
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import AuthDialog, { type Team } from './AuthDialog'
import MyMaps from './maps/MapLibrary'
import SoundMenu from './SoundMenu'
import AccountMenu from './AccountMenu'
import SettingsDialog from './SettingsDialog'
import ProfileDialog from './ProfileDialog'
import { migrateTrainingDraft } from './training/drafts'
import ScreenStage from './ScreenStage'
import { RulesTabs } from './matches/MatchGuide'
import MatchScreen from './matches/MatchScreen'
import {
  getMatchRoute,
  openMatchRoute,
  watchMatchRoute,
} from './matches/routes'
import useSiteAudio from './useSiteAudio'
import './App.css'

const LearningPage = lazy(() => import('./learning/LearningPage'))
const learningSection = 5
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
    title: 'Правила',
    public: true,
    description: 'Узнай, как устроено соревнование.',
  },
  { title: 'Тренировка', description: 'Проверь алгоритм на карте с ботами.' },
  { title: 'Обучение', description: 'Разберись, как змейка думает и ходит.' },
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
  const notify = useToast()
  const [team, setTeam] = useState<Team | null>(null)
  const [authMode, setAuthMode] = useState<
    'login' | 'register' | 'required' | null
  >(null)
  const [pendingSection, setPendingSection] = useState<number | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [accountDialog, setAccountDialog] = useState<
    'profile' | 'settings' | null
  >(null)
  const matchRoute = useSyncExternalStore(watchMatchRoute, getMatchRoute)
  const [activeSection, setActiveSection] = useState<number | null>(null)
  const page = useMemo(
    () => ({
      key:
        matchRoute === null
          ? `menu:${activeSection ?? ''}`
          : `route:${matchRoute}`,
      matchRoute,
      activeSection,
    }),
    [matchRoute, activeSection],
  )
  const {
    musicVolume,
    musicNeedsGesture,
    effectsVolume,
    changeMusic,
    changeEffects,
    playHover,
  } = useSiteAudio()
  useEffect(() => {
    fetch('/api/auth/me')
      .then(async (response) => {
        if (response.ok) setTeam(await response.json())
      })
      .catch(() => {})
      .finally(() => setSessionLoading(false))
  }, [])

  const headingRef = useRef<HTMLHeadingElement>(null)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  const suggestedRole =
    pendingSection === 0 ||
    matchRoute === 'new' ||
    matchRoute === 'new-from-list'
      ? 'organizer'
      : pendingSection === 4 || matchRoute === 'training'
        ? 'participant'
        : undefined

  const primarySection = team?.role === 'participant' ? 1 : 0

  const visibleSections = sections
    .map((section, index) => ({ section, index }))
    .filter(
      ({ index }) =>
        !(
          (team?.role === 'participant' && index === 0) ||
          (team?.role !== 'organizer' && index === 2) ||
          (team?.role === 'organizer' && index === 4) ||
          (index === learningSection && team?.role !== 'participant')
        ),
    )

  function openSection(index: number) {
    if (sessionLoading) return
    if (!team && !sections[index].public) {
      setPendingSection(index)
      setAuthMode('required')
      return
    }
    showSection(index)
  }

  function showSection(index: number) {
    if (index === learningSection && team?.role !== 'participant') return
    if (index === 4) {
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

  async function confirmLogout() {
    setLogoutPending(true)
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) {
        notify('Не удалось выйти. Попробуйте ещё раз.', 'error')
        return
      }
      await closeModal(logoutDialog.current)
      setTeam(null)
      openMatchRoute(null)
      setActiveSection(null)
      requestAnimationFrame(() => loginButton.current?.focus())
    } catch {
      notify(
        'Не удалось связаться с сервером. Попробуйте выйти ещё раз.',
        'error',
      )
    } finally {
      setLogoutPending(false)
    }
  }

  function returnToMenu() {
    navigateToMenu(false)
  }

  function navigateToMenu(scrollToTop: boolean) {
    const previous =
      matchRoute === 'training'
        ? 4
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
    showMenu()
  }

  return (
    <div className="app-shell" onPointerOver={playHover}>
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
            if (pendingSection !== null) showSection(pendingSection)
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
          {team ? (
            <AccountMenu
              team={team}
              onMenu={() => navigateToMenu(true)}
              onProfile={() => setAccountDialog('profile')}
              onSettings={() => setAccountDialog('settings')}
              onLogout={() => {
                logoutDialog.current?.showModal()
              }}
            />
          ) : (
            !sessionLoading && (
              <>
                <div className="header-auth">
                  <button
                    ref={loginButton}
                    onClick={() => setAuthMode('login')}
                  >
                    Войти
                  </button>
                  <button
                    className="header-register"
                    onClick={() => setAuthMode('register')}
                  >
                    Регистрация
                  </button>
                </div>
                <SoundMenu
                  musicVolume={musicVolume}
                  musicNeedsGesture={musicNeedsGesture}
                  effectsVolume={effectsVolume}
                  changeMusic={changeMusic}
                  changeEffects={changeEffects}
                />
              </>
            )
          )}
        </div>
      </header>

      {team && accountDialog === 'profile' && (
        <ProfileDialog
          team={team}
          onClose={() => setAccountDialog(null)}
          onPhoto={setTeam}
          onMatch={(id) => {
            setActiveSection(null)
            openMatchRoute(id)
          }}
        />
      )}

      {team && accountDialog === 'settings' && (
        <SettingsDialog
          team={team}
          musicVolume={musicVolume}
          effectsVolume={effectsVolume}
          changeMusic={changeMusic}
          changeEffects={changeEffects}
          onSave={(updated) => {
            if (updated.username !== team.username)
              migrateTrainingDraft(team.id, team.username)
            setTeam(updated)
          }}
          onClose={() => setAccountDialog(null)}
        />
      )}

      <ModalDialog
        ref={logoutDialog}
        heading="Выйти из аккаунта?"
        cancelAction
        busy={logoutPending}
        footer={
          <button
            className="auth-secondary"
            disabled={logoutPending}
            onClick={confirmLogout}
          >
            {logoutPending ? 'Выходим…' : 'Выйти'}
          </button>
        }
      />

      <ScreenStage
        page={page}
        render={({ matchRoute, activeSection }) => {
          const selected = activeSection === 3 ? sections[activeSection] : null
          return matchRoute === 'maps' ? (
            team?.role === 'organizer' ? (
              <MyMaps key={team.id} onMenu={returnToMenu} />
            ) : (
              <main id="main" className="match-screen">
                <p
                  role="status"
                  data-screen-pending={sessionLoading || undefined}
                >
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
                  <Suspense
                    fallback={<p data-screen-pending>Загружаем тренировку…</p>}
                  >
                    <SoloTraining
                      key={team.id}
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
                    setAccountDialog(null)
                    setAuthMode('login')
                  }}
                  onMenu={returnToMenu}
                />
              )
            ) : (
              <main className="match-screen" id="main">
                <p
                  role="status"
                  data-screen-pending={sessionLoading || undefined}
                >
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
          ) : activeSection === learningSection &&
            team?.role === 'participant' ? (
            <Suspense fallback={<p data-screen-pending>Загружаем обучение…</p>}>
              <LearningPage onMenu={returnToMenu} headingRef={headingRef} />
            </Suspense>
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
                    <RulesTabs />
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
                          className={`menu-button fill-button ${index === primarySection ? 'is-featured' : ''}`}
                          onClick={() => openSection(index)}
                        >
                          <span className="menu-number">0{position + 1}</span>
                          <span className="menu-copy">
                            <span className="menu-title">{section.title}</span>
                            <span className="menu-description">
                              {section.description}
                            </span>
                          </span>
                        </button>
                      ))}
                    </nav>
                  </>
                )}
              </section>
            </main>
          )
        }}
      />
    </div>
  )
}

export default App
