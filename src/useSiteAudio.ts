import {
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import backgroundMusic from './assets/veil-of-serenity.mp3'

const musicKey = 'snake-arena.music'
const effectsKey = 'snake-arena.sound-effects'
const musicFadeDuration = 1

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

export default function useSiteAudio() {
  const contextRef = useRef<AudioContext>(null)
  const musicBuffer = useRef<AudioBuffer>(null)
  const musicGain = useRef<GainNode>(null)
  const musicOffset = useRef(0)
  const musicLevel = useRef(0)
  const nextHover = useRef(0)
  const [musicVolume, setMusicVolume] = useState(() =>
    savedVolume(musicKey, 12),
  )
  const [effectsVolume, setEffectsVolume] = useState(() =>
    savedVolume(effectsKey, 25),
  )
  const [musicBlocked, setMusicBlocked] = useState(false)
  const musicEnabled = musicVolume > 0
  const effectsEnabled = effectsVolume > 0
  const audioEnabled = musicEnabled || effectsEnabled

  const getContext = useCallback(() => {
    if (!window.AudioContext) return null
    return (contextRef.current ??= new AudioContext())
  }, [])

  const unlockAudio = useCallback(() => {
    const context = getContext()
    if (context && context.state !== 'running')
      void context.resume().catch(() => {})
  }, [getContext])

  useEffect(() => {
    musicLevel.current = musicVolume / 100
    if (musicGain.current) musicGain.current.gain.value = musicLevel.current
  }, [musicVolume])

  useEffect(() => {
    if (!musicEnabled) return
    const context = getContext()
    if (!context) return

    const request = new AbortController()
    let stopMusic: (() => void) | undefined
    const updateBlocked = () => setMusicBlocked(context.state !== 'running')
    context.addEventListener('statechange', updateBlocked)
    unlockAudio()

    async function loadTrack(audio: AudioContext) {
      if (musicBuffer.current) return musicBuffer.current
      const response = await fetch(backgroundMusic, { signal: request.signal })
      if (!response.ok) throw new Error('Не удалось загрузить фоновую музыку.')
      return audio.decodeAudioData(await response.arrayBuffer())
    }

    void loadTrack(context)
      .then((buffer) => {
        if (request.signal.aborted) return
        musicBuffer.current = buffer
        const source = context.createBufferSource()
        const fade = context.createGain()
        const volume = context.createGain()
        const start = context.currentTime
        source.buffer = buffer
        source.loop = true
        fade.gain.setValueAtTime(0, start)
        fade.gain.linearRampToValueAtTime(1, start + musicFadeDuration)
        volume.gain.value = musicLevel.current
        source.connect(fade).connect(volume).connect(context.destination)
        source.start(start, musicOffset.current)
        musicGain.current = volume
        updateBlocked()

        stopMusic = () => {
          musicOffset.current =
            (musicOffset.current + context.currentTime - start) %
            buffer.duration
          source.stop()
          source.disconnect()
          fade.disconnect()
          volume.disconnect()
          musicGain.current = null
        }
      })
      .catch(() => {
        // Если трек недоступен, звуковые эффекты продолжают работать.
      })

    return () => {
      request.abort()
      context.removeEventListener('statechange', updateBlocked)
      stopMusic?.()
    }
  }, [getContext, musicEnabled, unlockAudio])

  useEffect(() => {
    if (!audioEnabled) return
    window.addEventListener('click', unlockAudio)
    window.addEventListener('keydown', unlockAudio)
    return () => {
      window.removeEventListener('click', unlockAudio)
      window.removeEventListener('keydown', unlockAudio)
    }
  }, [audioEnabled, unlockAudio])

  useEffect(() => {
    return () => {
      void contextRef.current?.close().catch(() => {})
      contextRef.current = null
    }
  }, [])

  function changeMusic(volume: number) {
    saveVolume(musicKey, volume)
    setMusicVolume(volume)
    if (!musicEnabled && volume > 0) unlockAudio()
  }

  function changeEffects(volume: number) {
    saveVolume(effectsKey, volume)
    setEffectsVolume(volume)
    if (!effectsEnabled && volume > 0) unlockAudio()
  }

  function playHover(event: PointerEvent) {
    const context = contextRef.current
    if (
      !effectsEnabled ||
      context?.state !== 'running' ||
      event.pointerType === 'touch' ||
      event.buttons !== 0 ||
      !(event.target instanceof Element)
    )
      return
    const control = event.target.closest('button, a[href], summary')
    if (
      !control ||
      control.matches(':disabled, [aria-disabled="true"]') ||
      (event.relatedTarget instanceof Node &&
        control.contains(event.relatedTarget))
    )
      return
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
    musicVolume,
    musicNeedsGesture: musicEnabled && musicBlocked,
    effectsVolume,
    changeMusic,
    changeEffects,
    playHover,
  }
}
