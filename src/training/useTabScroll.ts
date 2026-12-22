import { useLayoutEffect, useRef, useState } from 'react'

export function useTabScroll<T extends string>(initialTab: T) {
  const [tab, setTab] = useState(initialTab)
  const positions = useRef(new Map<T, number>())

  useLayoutEffect(() => {
    const top = positions.current.get(tab)
    if (top !== undefined) window.scrollTo({ top, behavior: 'instant' })
  }, [tab])

  function selectTab(next: T) {
    if (next === tab) return
    positions.current.set(tab, window.scrollY)
    setTab(next)
  }

  return [tab, selectTab] as const
}
