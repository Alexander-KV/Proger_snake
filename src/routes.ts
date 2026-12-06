export type MatchRoute = 'list' | 'new' | number
type PresentationRoute = `#/matches/${number}/presentation`
export type AppRoute = MatchRoute | 'training' | PresentationRoute

export function presentationUrl(id: number): PresentationRoute {
  return `#/matches/${id}/presentation`
}

export function isPresentationRoute(
  route: AppRoute | null,
): route is PresentationRoute {
  return typeof route === 'string' && route.endsWith('/presentation')
}

export function getRoute(): AppRoute | null {
  const hash = window.location.hash
  if (hash === '#/training') return 'training'
  if (hash === '#/matches') return 'list'
  if (hash === '#/matches/new') return 'new'
  const presentation = Number(
    /^#\/matches\/([1-9]\d*)\/presentation$/.exec(hash)?.[1],
  )
  if (Number.isSafeInteger(presentation)) return presentationUrl(presentation)
  const id = Number(/^#\/matches\/([1-9]\d*)$/.exec(hash)?.[1])
  return Number.isSafeInteger(id) ? id : null
}

export function watchRoute(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function openRoute(route: AppRoute | null) {
  const hash = isPresentationRoute(route)
    ? route
    : route === null
      ? '#main'
      : route === 'training'
        ? '#/training'
        : route === 'list'
          ? '#/matches'
          : '#/matches/' + route
  window.location.hash = hash
}
