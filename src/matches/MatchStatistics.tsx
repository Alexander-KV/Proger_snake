import { useEffect, useState, type ReactNode } from 'react'
import AlgorithmStatistics, {
  type AlgorithmSample,
} from '../training/AlgorithmStatistics'
import { ArenaBoard } from '../training/ArenaBoard'
import type { Arena } from '../training/api'
import type { MatchLobbyData } from './socket'
import { tickDuration } from './rules'
import RoundPicker from './RoundPicker'

function RoundStatistics({
  data,
  round,
  roundPicker,
}: {
  data: MatchLobbyData
  round: number
  roundPicker: ReactNode
}) {
  const [samples, setSamples] = useState<AlgorithmSample[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const matchId = data.id
  const archived = data.round_results.find(({ number }) => number === round)
  const roundTicks = archived
    ? archived.arena?.tick
    : (data.arena?.tick ?? data.game?.tick)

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
      <>
        {roundPicker}
        <div role="alert">
          <p>Не удалось загрузить статистику раунда.</p>
          <button
            className="match-button"
            type="button"
            onClick={() => {
              setError(false)
              setAttempt(attempt + 1)
            }}
          >
            Повторить
          </button>
        </div>
      </>
    )
  if (!samples)
    return (
      <>
        {roundPicker}
        <p role="status">Загружаем статистику…</p>
      </>
    )
  if (!samples.length)
    return (
      <>
        {roundPicker}
        <p>
          Для вашей команды в этом раунде нет замеров.
          {roundTicks !== undefined && ` Всего тактов: ${roundTicks}.`}
        </p>
      </>
    )
  return (
    <AlgorithmStatistics
      samples={samples}
      roundTicks={roundTicks}
      roundPicker={roundPicker}
      deadlineAt={(tick) => tickDuration(data.rules, tick - 1)}
      renderFrame={(tick) => (
        <RoundFrame data={data} round={round} tick={tick} />
      )}
    />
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
  const [preview, setPreview] = useState<{
    requested: number
    frame?: Arena
    duration: number
  }>()
  const archive = data.round_results.find(({ number }) => number === round)
  const roundData = archive ?? data
  const forwardDuration = tickDuration(data.rules, tick - 1)
  const backwardDuration = tickDuration(data.rules, tick)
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
        if (request.signal.aborted) return
        setPreview((previous) => ({
          requested: tick,
          frame: result?.tick === tick ? result : previous?.frame,
          duration:
            result?.tick === tick && previous?.frame
              ? previous.frame.tick < tick
                ? forwardDuration
                : backwardDuration
              : 0,
        }))
      })
      .catch(() => {
        if (!request.signal.aborted)
          setPreview((previous) => ({
            requested: tick,
            frame: previous?.frame,
            duration: 0,
          }))
      })
    return () => request.abort()
  }, [matchId, round, tick, forwardDuration, backwardDuration])

  const frame = preview?.frame
  const pending = preview?.requested !== tick
  return (
    <div className="match-statistics-frame">
      {frame && (
        <ArenaBoard
          arena={frame}
          heading="Карта такта"
          motionDuration={preview?.duration ?? 0}
          snakeColors={roundData.snake_colors}
          snakeSkins={roundData.snake_skins}
        />
      )}
      {pending ? (
        <p role="status">Загружаем карту такта {tick}…</p>
      ) : frame?.tick !== tick ? (
        <p role="status">Не удалось открыть карту такта {tick}.</p>
      ) : null}
    </div>
  )
}

export default function MatchStatistics({ data }: { data: MatchLobbyData }) {
  const [selected, setSelected] = useState<number>()
  const ended = data.status === 'break' || data.status === 'finished'
  const rounds = ended
    ? [...data.round_results, { ...data, number: data.round_number }]
    : data.round_results
  const skipped = rounds.filter(
    (round) =>
      round.finish_reason ||
      round.skipped.some(({ id }) => id === data.my_team_id),
  )
  const available = rounds
    .filter((round) => !skipped.includes(round))
    .map(({ number }) => number)
  const round =
    selected !== undefined && available.includes(selected)
      ? selected
      : available.at(-1)
  const roundPicker = (
    <RoundPicker
      count={data.round_schedule.length}
      available={available}
      skipped={skipped.map(({ number }) => number)}
      current={ended ? undefined : data.round_number}
      selected={round}
      onSelect={setSelected}
    />
  )
  return (
    <div className="match-statistics-workspace">
      {round === undefined ? (
        <>
          {roundPicker}
          <p>Пока нет раундов со статистикой вашей команды.</p>
        </>
      ) : (
        <RoundStatistics
          key={round}
          data={data}
          round={round}
          roundPicker={roundPicker}
        />
      )}
    </div>
  )
}
