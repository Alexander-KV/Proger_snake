import { useEffect, useRef, useState } from 'react'
import type { Arena } from '../training/api'
import type { MatchLobbyData } from './socket'

import { tickDuration } from './rules'
const pageSize = 48
const frameError = 'Не удалось загрузить такт. Попробуйте ещё раз.'

type Playback = {
  arena: Arena
  duration: number
  action:
    | { type: 'step'; tick: number; playAfter?: boolean }
    | { type: 'catch-up' }
    | { type: 'play' }
    | null
  error?: string
}

function fromStart(arena: Arena, tick: number): Playback {
  return { arena, duration: 0, action: { type: 'step', tick, playAfter: true } }
}

export default function useMatchPlayback(
  data: MatchLobbyData | undefined,
  startAtBeginning = false,
) {
  const live = data?.arena ?? null
  const firstTick = data?.first_replay_tick ?? null
  const liveDuration = data?.tick_duration_ms ?? 0
  const [speed, setSpeed] = useState(1)
  const id = data?.id
  const roundNumber = data?.round_number
  const [playback, setPlayback] = useState<Playback | null>(() =>
    startAtBeginning && live && firstTick !== null
      ? fromStart(live, firstTick)
      : null,
  )
  const replayDuration =
    data && playback
      ? tickDuration(data.rules, playback.arena.tick) / speed
      : liveDuration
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
      if (
        action.type !== 'step' &&
        lag <= 1 &&
        (action.type === 'catch-up' || !latest.current?.finished)
      ) {
        setPlayback(null)
        return
      }
      if (action.type === 'play' && lag <= 0) {
        setPlayback({ arena, duration, action: null })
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
            action.type === 'play'
              ? replayDuration
              : action.type === 'step'
                ? 0
                : Math.min(
                    liveDuration,
                    Math.max(24, (liveDuration * 2) / (lag + 1)),
                  ),
          action:
            action.type === 'step'
              ? action.playAfter && !next.finished
                ? { type: 'play' }
                : null
              : action.type === 'play' && next.finished
                ? null
                : action,
        })
      } catch {
        if (!signal.aborted)
          setPlayback({ arena, duration, action: null, error: frameError })
      }
    }

    const timer = window.setTimeout(
      () => void advance(),
      action.type === 'play'
        ? replayDuration
        : action.type === 'catch-up'
          ? duration
          : 0,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [firstTick, id, liveDuration, playback, roundNumber, replayDuration])

  const arena = playback?.arena ?? live
  const catchingUp = playback?.action?.type === 'catch-up'
  const playing = playback?.action?.type === 'play'
  const stepping = playback?.action?.type === 'step'
  const starting =
    playback?.action?.type === 'step' && playback.action.playAfter === true
  const canStep = playback !== null && !catchingUp && !playing && !stepping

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

  function seek(tick: number) {
    if (
      !playback ||
      !live ||
      firstTick === null ||
      tick < firstTick ||
      tick > live.tick
    )
      return
    setPlayback({
      ...playback,
      action: { type: 'step', tick },
      error: undefined,
    })
  }

  function play() {
    if (canStep)
      setPlayback({ ...playback, action: { type: 'play' }, error: undefined })
  }

  function resume() {
    if (!playback) return
    setPlayback({ ...playback, action: { type: 'catch-up' }, error: undefined })
  }

  function restart() {
    if (live && firstTick !== null) setPlayback(fromStart(live, firstTick))
  }

  return {
    arena,
    duration: playback?.duration ?? liveDuration,
    available:
      firstTick !== null && (data?.status === 'running' || live?.finished),
    paused: playback !== null,
    catchingUp,
    playing,
    seek,
    play,
    speed,
    setSpeed,
    position:
      playback?.action?.type === 'step' ? playback.action.tick : arena?.tick,

    stepping,
    starting,
    error: playback?.error,
    canBack:
      canStep && firstTick !== null && arena !== null && arena.tick > firstTick,
    canForward:
      canStep && live !== null && arena !== null && arena.tick < live.tick,
    pause,
    step,
    resume,
    restart,
  }
}
