import { useEffect, useRef, useState } from 'react'
import type { Arena } from '../training/api'
import type { MatchLobbyData } from './socket'

const pageSize = 48
const frameError = 'Не удалось загрузить такт. Попробуйте ещё раз.'

type Playback = {
  arena: Arena
  duration: number
  action: { type: 'step'; tick: number } | { type: 'catch-up' } | null
  error?: string
}

export default function useMatchPlayback(data: MatchLobbyData | undefined) {
  const live = data?.arena ?? null
  const firstTick = data?.first_replay_tick ?? null
  const liveDuration = data?.tick_duration_ms ?? 0
  const id = data?.id
  const roundNumber = data?.round_number
  const [playback, setPlayback] = useState<Playback | null>(null)
  const latest = useRef(live)
  const frames = useRef(new Map<number, Arena>())

  useEffect(() => {
    latest.current = live
  }, [live])

  useEffect(() => {
    if (!playback?.action || firstTick === null) return

    const { action, arena, duration } = playback
    const baseTick = firstTick
    const controller = new AbortController()
    const { signal } = controller

    async function readFrame(tick: number, start: number) {
      if (latest.current?.tick === tick) return latest.current
      const cached = frames.current.get(tick)
      if (cached) return cached
      const response = await fetch(
        `/api/matches/${id}/replay?start=${start}&limit=${pageSize}&round_number=${roundNumber}`,
        { signal },
      )
      if (!response.ok) throw new Error(frameError)
      const page: Arena[] = await response.json()
      if (signal.aborted) return
      for (const frame of page) frames.current.set(frame.tick, frame)
      return frames.current.get(tick)
    }

    async function advance() {
      const lag = (latest.current?.tick ?? arena.tick) - arena.tick
      if (action.type === 'catch-up' && lag <= 1) {
        setPlayback(null)
        return
      }

      const tick = action.type === 'step' ? action.tick : arena.tick + 1
      const start =
        baseTick + Math.floor((tick - baseTick) / pageSize) * pageSize
      try {
        const next = await readFrame(tick, start)
        if (signal.aborted) return
        if (!next) throw new Error(frameError)
        setPlayback({
          arena: next,
          duration:
            action.type === 'step'
              ? liveDuration
              : Math.min(
                  liveDuration,
                  Math.max(24, (liveDuration * 2) / (lag + 1)),
                ),
          action: action.type === 'catch-up' ? action : null,
        })
      } catch {
        if (!signal.aborted)
          setPlayback({ arena, duration, action: null, error: frameError })
      }
    }

    const timer = window.setTimeout(
      () => void advance(),
      action.type === 'catch-up' ? duration : 0,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [firstTick, id, liveDuration, playback, roundNumber])

  const arena = playback?.arena ?? live
  const catchingUp = playback?.action?.type === 'catch-up'
  const stepping = playback?.action?.type === 'step'
  const canStep = playback !== null && !catchingUp && !stepping

  function pause() {
    if (playback) {
      setPlayback({ ...playback, action: null, error: undefined })
    } else if (live && firstTick !== null) {
      setPlayback({
        arena: live,
        duration: liveDuration,
        action:
          live.finished && live.tick > firstTick
            ? { type: 'step', tick: firstTick }
            : null,
      })
    }
  }

  function step(direction: -1 | 1) {
    if (!canStep) return
    setPlayback({
      ...playback,
      action: { type: 'step', tick: playback.arena.tick + direction },
      error: undefined,
    })
  }

  function resume() {
    if (!playback) return
    setPlayback({ ...playback, action: { type: 'catch-up' }, error: undefined })
  }

  return {
    arena,
    duration: playback?.duration ?? liveDuration,
    available:
      firstTick !== null && (data?.status === 'running' || live?.finished),
    paused: playback !== null,
    catchingUp,
    stepping,
    error: playback?.error,
    canBack:
      canStep && firstTick !== null && arena !== null && arena.tick > firstTick,
    canForward:
      canStep && live !== null && arena !== null && arena.tick < live.tick,
    pause,
    step,
    resume,
  }
}
