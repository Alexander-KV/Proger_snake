import { useEffect, useRef, useState } from 'react'

const musicKey = 'snake-arena.music'
const effectsKey = 'snake-arena.sound-effects'
export const menuTransitionDuration = 1000

function savedVolume(key: string, defaultVolume: number) {
  try {
    const stored = localStorage.getItem(key)
    if (stored === 'off') return 0
    const volume = Number(stored ?? defaultVolume)
    if (Number.isInteger(volume) && volume >= 0 && volume <= 100) return volume
  } catch {
    // Используем исходную громкость, если хранилище недоступно.
  }
  return defaultVolume
}

function saveVolume(key: string, volume: number) {
  try {
    localStorage.setItem(key, String(volume))
  } catch {
    // Настройка продолжает действовать до закрытия страницы.
  }
}

function playMusic(audio: HTMLAudioElement | null) {
  if (!audio?.paused) return
  void audio.play().catch(() => {
    // Браузер может потребовать нажатия до начала воспроизведения.
  })
}

export default function useMenuAudio(onMainScreen: boolean) {
  const musicRef = useRef<HTMLAudioElement>(null)
  const musicLevel = useRef(0)
  const musicFade = useRef(onMainScreen ? 1 : 0)
  const effectsRef = useRef<AudioContext>(null)
  const nextHover = useRef(0)
  const [musicVolume, setMusicVolume] = useState(() =>
    savedVolume(musicKey, 12),
  )
  const [effectsVolume, setEffectsVolume] = useState(() =>
    savedVolume(effectsKey, 25),
  )
  const musicEnabled = musicVolume > 0
  const effectsEnabled = effectsVolume > 0

  useEffect(() => {
    musicLevel.current = musicVolume / 100
    if (musicRef.current)
      musicRef.current.volume = musicLevel.current * musicFade.current
  }, [musicVolume])

  useEffect(() => {
    const audio = musicRef.current
    if (!audio) return
    const target = onMainScreen ? 1 : 0
    const initial = musicFade.current
    if (target === initial) return
    const started = performance.now()
    let frame = 0
    const finish = () => {
      cancelAnimationFrame(frame)
      musicFade.current = target
      audio.volume = musicLevel.current * target
      if (!onMainScreen) audio.pause()
    }
    const fade = () => {
      const progress = Math.min(
        1,
        (performance.now() - started) / menuTransitionDuration,
      )
      musicFade.current = initial + (target - initial) * progress
      audio.volume = musicLevel.current * musicFade.current
      if (progress < 1) frame = requestAnimationFrame(fade)
    }
    frame = requestAnimationFrame(fade)
    const timer = window.setTimeout(finish, menuTransitionDuration)
    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [onMainScreen])

  useEffect(() => {
    const audio = musicRef.current
    if (!audio) return
    if (!musicEnabled) {
      audio.pause()
      return
    }
    if (!onMainScreen) return
    const start = () => playMusic(audio)
    start()
    window.addEventListener('click', start)
    window.addEventListener('keydown', start)
    return () => {
      window.removeEventListener('click', start)
      window.removeEventListener('keydown', start)
    }
  }, [onMainScreen, musicEnabled])

  function unlockEffects() {
    if (!window.AudioContext) return
    const context = (effectsRef.current ??= new AudioContext())
    if (context.state !== 'running') void context.resume().catch(() => {})
  }

  useEffect(() => {
    if (!onMainScreen || !effectsEnabled) return
    window.addEventListener('click', unlockEffects)
    window.addEventListener('keydown', unlockEffects)
    return () => {
      window.removeEventListener('click', unlockEffects)
      window.removeEventListener('keydown', unlockEffects)
    }
  }, [onMainScreen, effectsEnabled])

  useEffect(() => {
    const audio = musicRef.current
    return () => {
      audio?.pause()
      void effectsRef.current?.close().catch(() => {})
      effectsRef.current = null
    }
  }, [])

  function changeMusic(volume: number) {
    saveVolume(musicKey, volume)
    setMusicVolume(volume)
    const audio = musicRef.current
    if (!musicEnabled && volume > 0 && onMainScreen && audio) {
      audio.volume = (volume / 100) * musicFade.current
      playMusic(audio)
    }
  }

  function changeEffects(volume: number) {
    saveVolume(effectsKey, volume)
    setEffectsVolume(volume)
    if (!effectsEnabled && volume > 0 && onMainScreen) unlockEffects()
  }

  function playHover() {
    const context = effectsRef.current
    if (!onMainScreen || !effectsEnabled || context?.state !== 'running') return
    const start = context.currentTime
    if (start < nextHover.current) return
    const end = start + 0.075
    nextHover.current = end

    const tone = context.createOscillator()
    const level = context.createGain()
    tone.frequency.setValueAtTime(660, start)
    tone.frequency.exponentialRampToValueAtTime(500, end)
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(
      (0.22 * effectsVolume) / 100,
      start + 0.008,
    )
    level.gain.linearRampToValueAtTime(0, end)
    tone.connect(level).connect(context.destination)
    tone.onended = () => level.disconnect()
    tone.start(start)
    tone.stop(end)
  }

  return {
    musicRef,
    musicVolume,
    effectsVolume,
    changeMusic,
    changeEffects,
    playHover,
  }
}
