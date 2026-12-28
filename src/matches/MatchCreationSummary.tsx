import type { CSSProperties, ReactNode } from 'react'
import MapPreview from '../maps/MapPreview'
import type { PreparedMap } from '../training/api'
import ControllerMethodList from './ControllerMethodList'
import type { ControllerType } from './controllerTypes'

type Round = {
  id: number
  preparation: number | ''
  pause: number | '' | null
}

function SummaryCard({
  title,
  description,
  onEdit,
  children,
}: {
  title: string
  description?: string
  onEdit: () => void
  children: ReactNode
}) {
  return (
    <section className="match-review-card">
      <header className="match-review-heading">
        <h2>{title}</h2>
        {description && <span>{description}</span>}
        <button
          type="button"
          className="match-button match-review-edit"
          aria-label={`Изменить: ${title.toLowerCase()}`}
          title={`Изменить: ${title.toLowerCase()}`}
          onClick={onEdit}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" />
          </svg>
        </button>
      </header>
      {children}
    </section>
  )
}

export default function MatchCreationSummary({
  name,
  capacity,
  tickLimit,
  intervalMs,
  allowedControllers,
  map,
  boardSize,
  rounds,
  busy,
  onEdit,
}: {
  name: string
  capacity: number
  tickLimit: number | ''
  intervalMs: number
  allowedControllers: ControllerType[]
  map?: PreparedMap
  boardSize: number
  rounds: Round[]
  busy: boolean
  onEdit: (step: number) => void
}) {
  const width = map?.arena.width ?? boardSize
  const height = map?.arena.height ?? boardSize
  const totalMinutes = rounds.reduce(
    (total, round) => total + Number(round.preparation) + Number(round.pause),
    0,
  )
  const roundWord =
    rounds.length === 1 ? 'раунд' : rounds.length <= 4 ? 'раунда' : 'раундов'

  return (
    <fieldset className="match-review" disabled={busy}>
      <div className="match-review-overview">
        <SummaryCard title="Настройки матча" onEdit={() => onEdit(0)}>
          {name && <p className="match-review-name">{name}</p>}
          <dl className="match-review-metrics">
            <div>
              <dt>Команды</dt>
              <dd>{capacity}</dd>
            </div>
            <div>
              <dt>Лимит тактов</dt>
              <dd>{tickLimit}</dd>
            </div>
            <div className="match-review-interval">
              <dt>Длительность такта</dt>
              <dd>{intervalMs} мс</dd>
            </div>
          </dl>
          <p>Способы создания алгоритма</p>
          <ControllerMethodList
            methods={allowedControllers}
            className="match-review-controllers"
          />
        </SummaryCard>
        <SummaryCard title="Игровая карта" onEdit={() => onEdit(1)}>
          <div className="match-review-map">
            <div className="match-review-preview">
              {map ? (
                <MapPreview arena={map.arena} zoomable />
              ) : (
                <div
                  className="map-grid"
                  style={
                    {
                      '--map-width': width,
                      '--map-height': height,
                    } as CSSProperties
                  }
                  aria-hidden="true"
                />
              )}
            </div>
            <div>
              <p className="match-review-name">
                {map?.name ?? 'Стандартная карта'}
              </p>
              <dl className="match-review-metrics">
                <div>
                  <dt>Размер поля</dt>
                  <dd>
                    {width} × {height}
                  </dd>
                </div>
              </dl>
              <p>{width * height} клеток</p>
            </div>
          </div>
        </SummaryCard>
      </div>
      <SummaryCard
        title="Расписание раундов"
        description={`${rounds.length} ${roundWord}`}
        onEdit={() => onEdit(2)}
      >
        <table className="match-review-rounds" aria-label="Расписание раундов">
          <thead>
            <tr>
              <th scope="col">Раунд</th>
              <th scope="col">Перерыв</th>
              <th scope="col">Подготовка</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((round, index) => (
              <tr key={round.id}>
                <th scope="row">Раунд {index + 1}</th>
                <td>{round.pause === null ? '—' : `${round.pause} мин.`}</td>
                <td>{round.preparation} мин.</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="match-review-total">
          <dt>
            <svg
              className="match-review-icon"
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l-3 2" />
            </svg>
            Подготовка и перерывы
          </dt>
          <dd>{totalMinutes} мин.</dd>
        </dl>
        <p className="match-review-note">
          Без учёта продолжительности игровых раундов
        </p>
      </SummaryCard>
    </fieldset>
  )
}
