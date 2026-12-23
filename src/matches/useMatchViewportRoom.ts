import { useLayoutEffect, useRef } from 'react'

export default function useMatchViewportRoom(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const region = ref.current
    if (!enabled || !region) return

    const screen = region.closest('.match-screen')
    const section =
      region.closest('.match-history-map') ?? region.closest('section')
    if (!screen || !section) return

    const fit = () => {
      if (!region.getClientRects().length) return
      const { top, bottom } = region.getBoundingClientRect()
      const sectionEnd = section.getBoundingClientRect().bottom
      const screenMargin = parseFloat(getComputedStyle(screen).marginBlockEnd)
      // Оставляем место для элементов после поля или графика.
      const available = Math.floor(
        window.innerHeight -
          (top + window.scrollY) -
          (sectionEnd - bottom) -
          screenMargin,
      )
      const limit = `${available}px`
      if (region.style.getPropertyValue('--match-viewport-room') !== limit)
        region.style.setProperty('--match-viewport-room', limit)
    }

    let frame = 0
    const scheduleFit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    }
    const observer = new ResizeObserver(scheduleFit)
    observer.observe(screen)
    observer.observe(section)
    const header = screen.closest('.app-shell')?.querySelector('.site-header')
    if (header) observer.observe(header)
    window.addEventListener('resize', scheduleFit)
    fit()

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', scheduleFit)
      cancelAnimationFrame(frame)
    }
  }, [enabled])

  return ref
}
