import { useEffect, useState } from 'react'
import { useToast } from '../components/useToast'
import NumberField from '../components/NumberField'
import { MapCard } from '../maps/MapLibrary'
import { AppleFields, RoundMap } from './RoundPlanner'
import { appleCount, mapTitle, roundProblem, type Round } from './roundPlan'
import { intervals } from './rules'
import type { MatchLobbyData, MatchSocket, RoundSettings } from './socket'

type Props = {
  data: MatchLobbyData
  socket: MatchSocket
  disabled: boolean
  first: number
  onSave: (settings: object) => Promise<boolean>
}

export default function NextRoundSettings(props: Props) {
  const { first, data } = props
  const [selected, setSelected] = useState(first)
  const number = Math.max(first, selected)
  const revision = data.round_schedule[number - 1].revision ?? 0
  return (
    <section className="match-round-map-layout">
      <div className="plan-fields">
        <label>
          Настройки раунда
          <select
            aria-label="Номер раунда"
            value={number}
            onChange={(event) => setSelected(Number(event.target.value))}
          >
            {data.round_schedule.map(
              (entry, i) =>
                i + 1 >= first && (
                  <option value={i + 1} key={i}>
                    Раунд {i + 1} · {entry.map_name || 'Стандартная карта'}
                  </option>
                ),
            )}
          </select>
        </label>
      </div>
      <RoundEditor
        key={[number, revision].join('-')}
        {...props}
        number={number}
      />
    </section>
  )
}

function RoundEditor({
  data,
  number,
  socket,
  disabled,
  onSave,
}: Props & { number: number }) {
  const notify = useToast()
  const [initial, setInitial] = useState<RoundSettings>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [changes, setChanges] = useState<Partial<Round>>({})
  const [choosing, setChoosing] = useState(false)
  const id = data.id
  useEffect(() => {
    let current = true
    socket
      .send('get_round_settings', { match_id: id, round_number: number })
      .then(({ settings }) => {
        if (!settings) throw new Error('Нет настроек раунда.')
        if (current) setInitial(settings)
      })
      .catch((failure: Error) => {
        if (current) setError(failure.message)
      })
    return () => {
      current = false
    }
  }, [socket, id, number, attempt])
  if (error)
    return (
      <div role="alert">
        {error}{' '}
        <button
          type="button"
          className="match-link"
          onClick={() => {
            setError('')
            setAttempt(attempt + 1)
          }}
        >
          Повторить
        </button>
      </div>
    )
  if (!initial) return <p role="status">Загружаем настройки…</p>
  const preparing = number === data.round_number && data.status !== 'waiting'
  const editPause =
    number > 1 &&
    !preparing &&
    !(data.status === 'break' && number === data.round_number + 1)
  const round: Round = {
    ...initial,
    normal: initial.food?.normal ?? appleCount(initial.map, 'normal'),
    gold: initial.food?.gold ?? appleCount(initial.map, 'gold'),
    randomize: initial.food?.randomize ?? false,
    replenish: initial.food?.replenish ?? true,
    ...changes,
  }
  function change(values: Partial<Round>) {
    setChanges((previous) => ({ ...previous, ...values }))
  }
  if (choosing)
    return (
      <div className="round-planner">
        <RoundMap
          round={round}
          capacity={data.capacity}
          close={() => setChoosing(false)}
          choose={(map) => {
            change({
              map,
              normal: appleCount(map, 'normal'),
              gold: appleCount(map, 'gold'),
            })
            setChoosing(false)
          }}
        />
      </div>
    )
  const problem = roundProblem(round, data.capacity, number - 1)
  const dirty = Object.keys(changes).length > 0
  const custom = typeof round.map !== 'number' ? round.map : null
  return (
    <form
      className="match-round-map-layout"
      onSubmit={async (event) => {
        event.preventDefault()
        if (disabled || problem || !dirty) return
        const saved = await onSave({
          round_number: number,
          revision: initial.revision,
          map_draft: custom?.draft ?? null,
          map_name: custom?.name || undefined,
          board_size: custom ? undefined : round.map,
          tick_limit: preparing ? undefined : round.ticks,
          preparation_minutes: preparing ? undefined : round.preparation,
          break_before_minutes: editPause ? round.pause : undefined,
          interval_ms: preparing ? undefined : round.interval,
          food: {
            normal: round.normal,
            gold: round.gold,
            randomize: round.randomize,
            replenish: round.replenish,
          },
        })
        if (saved)
          notify('Настройки раунда ' + number + ' сохранены.', 'success')
      }}
    >
      <div className="round-editor-map">
        {custom ? (
          <div className="match-round-map-card">
            <MapCard map={custom} />
          </div>
        ) : (
          <strong>{mapTitle(round.map)}</strong>
        )}
        <button
          type="button"
          className="match-button"
          disabled={disabled}
          onClick={() => setChoosing(true)}
        >
          Заменить карту
        </button>
      </div>
      {!preparing && (
        <fieldset className="plan-fields" disabled={disabled}>
          <NumberField
            label="Подготовка, мин."
            min={1}
            max={120}
            required
            value={round.preparation}
            onValueChange={(preparation) => change({ preparation })}
          />
          {editPause && (
            <NumberField
              label="Перерыв до раунда, мин."
              min={0}
              max={120}
              required
              value={round.pause}
              onValueChange={(pause) => change({ pause })}
            />
          )}
          <NumberField
            label="Лимит тактов"
            min={1}
            max={1000}
            required
            value={round.ticks}
            onValueChange={(ticks) => change({ ticks })}
          />
          <label>
            Такт, мс
            <select
              value={round.interval}
              onChange={(event) =>
                change({ interval: Number(event.target.value) })
              }
            >
              {intervals.map((ms) => (
                <option key={ms}>{ms}</option>
              ))}
            </select>
          </label>
        </fieldset>
      )}
      <fieldset className="plan-food" disabled={disabled}>
        <legend>Яблоки</legend>
        <AppleFields round={round} change={change} />
      </fieldset>
      {problem && (
        <p role="alert" className="match-error">
          {problem}
        </p>
      )}
      <div className="match-actions">
        <button
          type="submit"
          className="match-button is-primary"
          disabled={disabled || !!problem || !dirty}
        >
          Сохранить настройки
        </button>
        {dirty && (
          <button
            type="button"
            className="match-button"
            disabled={disabled}
            onClick={() => setChanges({})}
          >
            Отменить изменения
          </button>
        )}
      </div>
    </form>
  )
}
