import { useEffect, useRef, useState } from 'react'
import ModalDialog from '../components/ModalDialog'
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
}: {
  data: MatchLobbyData
  round: number
}) {
  const [samples, setSamples] = useState<AlgorithmSample[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [previewTick, setPreviewTick] = useState<number>()
  const previewDialog = useRef<HTMLDialogElement>(null)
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
    )
  if (!samples) return <p role="status">Загружаем статистику…</p>
  if (!samples.length)
    return (
      <p>
        Для вашей команды в этом раунде нет замеров.
        {roundTicks !== undefined && ` Всего тактов: ${roundTicks}.`}
      </p>
    )
  return (
    <>
      <AlgorithmStatistics
        samples={samples}
        roundTicks={roundTicks}
        deadlineAt={(tick) => tickDuration(data.rules, tick - 1)}
        onOpenTick={(tick) => {
          setPreviewTick(tick)
          previewDialog.current?.showModal()
        }}
      />
      <ModalDialog
        ref={previewDialog}
        heading={
          previewTick === undefined
            ? 'Карта такта'
            : `Карта такта ${previewTick}`
        }
        className="match-statistics-frame"
        onClose={() => {
          if (!previewDialog.current?.open) setPreviewTick(undefined)
        }}
      >
        {previewTick !== undefined && (
          <RoundFrame
            key={previewTick}
            data={data}
            round={round}
            tick={previewTick}
          />
        )}
      </ModalDialog>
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
  return (
    <div className="match-statistics-workspace">
      <RoundPicker
        count={data.round_schedule.length}
        available={available}
        skipped={skipped.map(({ number }) => number)}
        current={ended ? undefined : data.round_number}
        selected={round}
        onSelect={setSelected}
      />
      {round === undefined ? (
        <p>Пока нет раундов со статистикой вашей команды.</p>
      ) : (
        <RoundStatistics key={round} data={data} round={round} />
      )}
    </div>
  )
}
