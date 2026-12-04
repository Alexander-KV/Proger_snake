export type MatchRoute = 'list' | 'new' | number
export type AppRoute = MatchRoute | 'training'

export function getRoute(): AppRoute | null {
  const hash = window.location.hash
  if (hash === '#/training') return 'training'
  if (hash === '#/matches') return 'list'
  if (hash === '#/matches/new') return 'new'
  const id = Number(/^#\/matches\/([1-9]\d*)$/.exec(hash)?.[1])
  return Number.isSafeInteger(id) ? id : null
}

export function watchRoute(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function openRoute(route: AppRoute | null) {
  const hash =
    route === null
      ? '#main'
      : route === 'training'
        ? '#/training'
        : route === 'list'
          ? '#/matches'
          : '#/matches/' + route
  window.location.hash = hash
}
