import { useEffect, useRef, useState } from 'react'
import type { Cell } from '../matches/socket'
import {
  trainingRequest,
  type Bot,
  type Config,
  type MapOption,
  type PreparedMap,
} from './api'
import { paintCells, type Brush } from './mapDraft'

function messageOf(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Не удалось подготовить карту.'
}

export default function useMapEditor(generateOnOpen = false) {
  const [map, setMap] = useState<PreparedMap>()
  const [options, setOptions] = useState<MapOption[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const active = useRef(false)
  const pending = useRef(true)

  useEffect(() => {
    active.current = true
    let disposed = false
    void Promise.allSettled([
      trainingRequest<MapOption[]>('/maps'),
      generateOnOpen
        ? trainingRequest<PreparedMap>('/maps/generate', {
            method: 'POST',
            body: {},
          })
        : undefined,
    ]).then(([saved, generated]) => {
      if (disposed) return
      if (saved.status === 'fulfilled') setOptions(saved.value)
      else setError(messageOf(saved.reason))
      if (generated.status === 'fulfilled') setMap(generated.value)
      else setError(messageOf(generated.reason))
      pending.current = false
      setBusy(false)
    })
    return () => {
      disposed = true
      active.current = false
    }
  }, [generateOnOpen])

  async function change(
    operation: () => Promise<PreparedMap>,
    success: string,
  ) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = await operation()
      if (!active.current) return
      setMap(next)
      setNotice(success)
      return next
    } catch (failure) {
      if (active.current) setError(messageOf(failure))
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }

  function prepare(config: Config, kind: 'generate' | 'clear') {
    return change(
      () =>
        trainingRequest<PreparedMap>(`/maps/${kind}`, {
          method: 'POST',
          body:
            kind === 'clear' && map
              ? { config, seed: map.draft.seed }
              : { config },
        }),
      kind === 'clear' ? 'Поле очищено.' : 'Карта готова.',
    )
  }

  function load(id: number) {
    return change(
      () => trainingRequest<PreparedMap>(`/maps/${id}`),
      'Карта загружена.',
    )
  }

  async function save(name: string, bots?: Bot[]) {
    if (!map || !name.trim()) return
    const next = await change(
      () =>
        trainingRequest<PreparedMap>('/maps', {
          method: 'POST',
          body: { name, draft: map.draft, bots: bots ?? map.bots },
        }),
      'Карта сохранена.',
    )
    if (next && next.id !== null && next.name !== null) {
      const option = { id: next.id, name: next.name }
      setOptions((previous) => [option, ...previous])
    }
    return next
  }

  function paint(cells: Cell[], brush: Brush) {
    if (pending.current) return
    setMap((previous) => previous && paintCells(previous, cells, brush))
    setNotice('')
  }

  return { map, options, busy, error, notice, prepare, load, save, paint }
}
