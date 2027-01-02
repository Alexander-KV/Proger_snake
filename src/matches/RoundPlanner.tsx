import { Fragment, useState } from 'react'
import NumberField from '../components/NumberField'
import { MapLibrary } from '../maps/MapLibrary'
import MapEditor from '../maps/MapEditor'
import MapPreview from '../maps/MapPreview'
import { standardBoardSizes, snakeLimit } from '../training/api'
import { intervals } from './rules'
import { mapTitle, type Round } from './roundPlan'

type Change = (changes: Partial<Round>) => void

export function AppleFields({
  round,
  change,
}: {
  round: Round
  change: Change
}) {
  return (
    <div className="plan-fields">
      <NumberField
        label="Обычные яблоки"
        value={round.normal}
        required
        min={0}
        max={10000}
        onValueChange={(normal) => change({ normal })}
      />
      <NumberField
        label="Золотые яблоки"
        value={round.gold}
        required
        min={0}
        max={10000}
        onValueChange={(gold) => change({ gold })}
      />
      <label>
        Начальные позиции
        <select
          value={round.randomize ? 'random' : 'fixed'}
          onChange={(event) =>
            change({ randomize: event.target.value === 'random' })
          }
        >
          <option value="random">Случайные каждый раунд</option>
          <option value="fixed">Фиксированные</option>
        </select>
      </label>
      <label className="plan-check">
        <input
          type="checkbox"
          checked={round.replenish}
          onChange={(event) => change({ replenish: event.target.checked })}
        />
        Восполнять яблоки
      </label>
    </div>
  )
}

export function RoundMap({
  round,
  capacity,
  choose,
  close,
}: {
  round: Round
  capacity: number
  choose: (map: Round['map']) => void
  close: () => void
}) {
  const [editor, setEditor] = useState<'new' | 'edit'>()
  if (editor)
    return (
      <MapEditor
        mode="match"
        capacity={capacity}
        initial={
          editor === 'edit' && typeof round.map !== 'number'
            ? round.map
            : undefined
        }
        onApply={choose}
        onCancel={() => setEditor(undefined)}
      />
    )
  return (
    <>
      <div className="match-actions">
        <select
          aria-label="Стандартная карта"
          value=""
          onChange={(event) => choose(Number(event.target.value))}
        >
          <option value="" disabled>
            Стандартная карта
          </option>
          {standardBoardSizes
            .filter((size) => snakeLimit(size, size) >= capacity)
            .map((size) => (
              <option key={size} value={size}>
                {size} × {size}
              </option>
            ))}
        </select>
        <button
          className="match-button"
          type="button"
          onClick={() => setEditor('new')}
        >
          Создать карту
        </button>
        {typeof round.map !== 'number' && (
          <button
            className="match-button"
            type="button"
            onClick={() => setEditor('edit')}
          >
            Редактировать карту
          </button>
        )}
        <button className="match-button" type="button" onClick={close}>
          К расписанию
        </button>
      </div>
      <MapLibrary capacity={capacity} onSelect={choose} />
    </>
  )
}

export function RoundMapLabel({ map }: { map: Round['map'] }) {
  return (
    <span className="plan-map">
      {typeof map !== 'number' && (
        <span className="plan-thumb">
          <MapPreview arena={map.arena} />
        </span>
      )}
      {mapTitle(map)}
    </span>
  )
}

export default function RoundPlanner({
  rounds,
  common,
  capacity,
  count,
  setCount,
  update,
  updateCommon,
  editing,
  setEditing,
}: {
  rounds: Round[]
  common: Round
  capacity: number
  count: number | ''
  setCount: (count: number | '') => void
  update: (indices: number[], values: Partial<Round> | null) => void
  updateCommon: Change
  editing: number | null
  setEditing: (index: number | null) => void
}) {
  const [selected, setSelected] = useState<number[]>([])
  const [expanded, setExpanded] = useState(false)
  const [food, setFood] = useState<number>()
  const targets = selected.filter((index) => index < rounds.length)
  if (editing !== null)
    return (
      <div className="round-planner">
        <h2>Карта раунда {editing + 1}</h2>
        <RoundMap
          round={rounds[editing]}
          capacity={capacity}
          close={() => setEditing(null)}
          choose={(map) => {
            update([editing], { map })
            setEditing(null)
          }}
        />
      </div>
    )
  return (
    <div className="round-planner">
      <div className="plan-fields">
        <NumberField
          label="Количество раундов"
          min={1}
          max={20}
          required
          value={count}
          onValueChange={setCount}
        />
        <NumberField
          label="Подготовка, мин."
          min={1}
          max={120}
          required
          value={common.preparation}
          onValueChange={(preparation) => updateCommon({ preparation })}
        />
        {rounds.length > 1 && (
          <NumberField
            label="Перерыв между раундами, мин."
            min={0}
            max={120}
            required
            value={common.pause}
            onValueChange={(pause) => updateCommon({ pause })}
          />
        )}
      </div>
      <details
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary>Индивидуальные настройки раундов</summary>
        <div className="match-actions">
          <label className="plan-check">
            <input
              type="checkbox"
              checked={targets.length === rounds.length}
              onChange={(event) =>
                setSelected(event.target.checked ? rounds.map((_, i) => i) : [])
              }
            />
            Выбрать все
          </label>
          <button
            type="button"
            className="match-button"
            disabled={!targets.length}
            onClick={() => update(targets, null)}
          >
            Сбросить выбранные
          </button>
          <span className="match-muted">
            Отметьте раунды и нажмите «Скопировать» у образца.
          </span>
        </div>
        <div className="plan-scroll">
          <table className="match-review-rounds plan-table">
            <thead>
              <tr>
                <th>Раунд</th>
                <th>Карта</th>
                <th>Подготовка, мин</th>
                <th>Перерыв до, мин</th>
                <th>Такты</th>
                <th>Такт, мс</th>
                <th>Яблоки</th>
                <th>Настройки</th>
              </tr>
            </thead>
            <tbody>
              {rounds.map((round, i) => {
                const number = i + 1
                const change: Change = (values) => update([i], values)
                return (
                  <Fragment key={i}>
                    <tr>
                      <th scope="row">
                        <label className="plan-check">
                          <input
                            aria-label={'Выбрать раунд ' + number}
                            type="checkbox"
                            checked={targets.includes(i)}
                            onChange={(event) =>
                              setSelected(
                                event.target.checked
                                  ? [...targets, i]
                                  : targets.filter((n) => n !== i),
                              )
                            }
                          />
                          {number}
                        </label>
                      </th>
                      <td>
                        <button
                          className="match-link"
                          type="button"
                          aria-label={
                            'Карта раунда ' +
                            number +
                            ' · ' +
                            mapTitle(round.map)
                          }
                          onClick={() => {
                            setExpanded(true)
                            setEditing(i)
                          }}
                        >
                          <RoundMapLabel map={round.map} />
                        </button>
                      </td>
                      <td>
                        <NumberField
                          label={'Подготовка раунда ' + number}
                          hideLabel
                          min={1}
                          max={120}
                          required
                          value={round.preparation}
                          onValueChange={(preparation) =>
                            change({ preparation })
                          }
                        />
                      </td>
                      <td>
                        {i === 0 ? (
                          '—'
                        ) : (
                          <NumberField
                            label={'Перерыв перед раундом ' + number}
                            hideLabel
                            min={0}
                            max={120}
                            required
                            value={round.pause}
                            onValueChange={(pause) => change({ pause })}
                          />
                        )}
                      </td>
                      <td>
                        <NumberField
                          label={'Лимит раунда ' + number}
                          hideLabel
                          min={1}
                          max={1000}
                          required
                          value={round.ticks}
                          onValueChange={(ticks) => change({ ticks })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={'Такт раунда ' + number}
                          value={round.interval}
                          onChange={(e) =>
                            change({ interval: Number(e.target.value) })
                          }
                        >
                          {intervals.map((ms) => (
                            <option key={ms}>{ms}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="match-link"
                          aria-label={'Яблоки раунда ' + number}
                          aria-expanded={food === i}
                          onClick={() => setFood(food === i ? undefined : i)}
                        >
                          {round.normal} + {round.gold}
                        </button>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="match-link"
                          disabled={!targets.length}
                          onClick={() => {
                            update(targets, round)
                            setSelected([])
                          }}
                        >
                          Скопировать
                        </button>{' '}
                        <button
                          type="button"
                          className="match-link"
                          onClick={() => update([i], null)}
                        >
                          Сбросить
                        </button>
                      </td>
                    </tr>
                    {food === i && (
                      <tr>
                        <td colSpan={8}>
                          <fieldset className="plan-food">
                            <legend>Яблоки раунда {number}</legend>
                            <AppleFields round={round} change={change} />
                          </fieldset>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
