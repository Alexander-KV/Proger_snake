export type MatchRoute =
  'list' | 'new' | 'new-from-list' | 'maps' | number | `${number}?invite`

export function getMatchRoute(): MatchRoute | null {
  const hash = window.location.hash
  if (hash === '#/maps') return 'maps'
  if (hash === '#/matches') return 'list'
  if (hash === '#/matches/new?from=list') return 'new-from-list'
  if (hash === '#/matches/new') return 'new'
  const match = /^#\/matches\/([1-9]\d*)(\?invite)?$/.exec(hash)
  const id = Number(match?.[1])
  if (!Number.isSafeInteger(id)) return null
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
