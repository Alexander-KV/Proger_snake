import { useEffect, useState } from 'react'
import AlgorithmStatistics, {
  type AlgorithmSample,
} from '../training/AlgorithmStatistics'
import { ArenaBoard } from '../training/ArenaBoard'
import type { Arena } from '../training/api'
import type { MatchLobbyData } from './socket'

function RoundStatistics({
  data,
  round,
}: {
  data: MatchLobbyData
  round: number
}) {
  const [samples, setSamples] = useState<AlgorithmSample[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [previewTick, setPreviewTick] = useState<number>()
  const matchId = data.id

  useEffect(() => {
    const request = new AbortController()
    void fetch(`/api/matches/${matchId}/statistics?round_number=${round}`, {
      signal: request.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error()
        const samples: AlgorithmSample[] = await response.json()
        if (!request.signal.aborted) setSamples(samples)
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true)
      })
    return () => request.abort()
  }, [matchId, round, attempt])

  if (error)
    return (
      <div role="alert">
        <p>Не удалось загрузить статистику раунда.</p>
        <button
          className="match-button"
          onClick={() => {
            setError(false)
            setAttempt(attempt + 1)
          }}
        >
          Повторить
        </button>
      </div>
    )
  if (!samples) return <p role="status">Загружаем статистику…</p>
  if (!samples.length)
    return <p>Для вашей команды в этом раунде нет замеров.</p>
  return (
    <>
      <AlgorithmStatistics samples={samples} onViewTick={setPreviewTick} />
      {previewTick !== undefined && (
        <RoundFrame
          key={previewTick}
          data={data}
          round={round}
          tick={previewTick}
        />
      )}
    </>
  )
}

function RoundFrame({
  data,
  round,
  tick,
}: {
  data: MatchLobbyData
  round: number
  tick: number
}) {
  const [frame, setFrame] = useState<Arena | null>()
  const matchId = data.id
  useEffect(() => {
    const request = new AbortController()
    void fetch(
      `/api/matches/${matchId}/replay?round_number=${round}&start=${tick}&limit=1`,
      {
        signal: request.signal,
      },
    )
      .then(async (response) => {
        if (!response.ok) throw new Error()
        const frames: Arena[] = await response.json()
        const result = frames[0]
        if (!request.signal.aborted)
          setFrame(result?.tick === tick ? result : null)
      })
      .catch(() => {
        if (!request.signal.aborted) setFrame(null)
      })
    return () => request.abort()
  }, [matchId, round, tick])

  if (frame === undefined)
    return <p role="status">Загружаем карту такта {tick}…</p>
  if (!frame) return <p role="status">Не удалось открыть карту такта {tick}.</p>
  const archive = data.round_results.find(({ number }) => number === round)
  return (
    <div className="algorithm-statistics-preview">
      <ArenaBoard
        arena={frame}
        motionDuration={0}
        snakeColors={archive?.snake_colors ?? data.snake_colors}
        snakeSkins={archive?.snake_skins ?? data.snake_skins}
      />
    </div>
  )
}

export default function MatchStatistics({ data }: { data: MatchLobbyData }) {
  const [selected, setSelected] = useState<number>()
  const last =
    data.status === 'break' || data.status === 'finished'
      ? data.round_number
      : data.round_number - 1
  if (!last) return <p>Статистика появится после первого раунда.</p>

  const round = Math.min(selected ?? last, last)
  return (
    <div className="algorithm-statistics">
      <label className="algorithm-statistics-round">
        Раунд
        <select
          value={round}
          onChange={(event) => setSelected(Number(event.target.value))}
        >
          {Array.from({ length: last }, (_, index) => (
            <option key={index + 1} value={index + 1}>
              Раунд {index + 1}
            </option>
          ))}
        </select>
      </label>
      <RoundStatistics key={round} data={data} round={round} />
    </div>
  )
}
