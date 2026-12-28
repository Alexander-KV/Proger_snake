export type MatchRoute =
  | 'list'
  | 'new'
  | 'new-from-list'
  | 'maps'
  | 'training'
  | 'rules'
  | `${number}?screen`
  | number
  | `${number}?invite`

export function getMatchRoute(): MatchRoute | null {
  const hash = window.location.hash
  if (hash === '#/training') return 'training'
  if (hash === '#/rules') return 'rules'
  if (hash === '#/maps') return 'maps'
  if (hash === '#/matches') return 'list'
  if (hash === '#/matches/new?from=list') return 'new-from-list'
  if (hash === '#/matches/new') return 'new'
  const match = /^#\/matches\/([1-9]\d*)(\?(?:invite|screen))?$/.exec(hash)
  const id = Number(match?.[1])
  if (!Number.isSafeInteger(id)) return null
  if (match?.[2] === '?screen') return `${id}?screen`
  return match?.[2] ? `${id}?invite` : id
}

export function watchMatchRoute(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function openMatchRoute(route: MatchRoute | null) {
  if (route === null) {
    if (!window.location.hash) return
    const oldURL = window.location.href
    window.history.pushState(
      null,
      '',
      window.location.pathname + window.location.search,
    )
    window.dispatchEvent(
      new HashChangeEvent('hashchange', {
        oldURL,
        newURL: window.location.href,
      }),
    )
    return
  }
  if (route === 'training' || route === 'rules') {
    window.location.hash = '#/' + route
    return
  }
  if (route === 'new-from-list') {
    window.location.hash = '#/matches/new?from=list'
    return
  }
  window.location.hash =
    route === 'maps'
      ? '#/maps'
      : route === 'list'
        ? '#/matches'
        : '#/matches/' + route
}
