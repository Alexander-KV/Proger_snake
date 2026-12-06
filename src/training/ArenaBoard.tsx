import type { CSSProperties } from 'react'
import SnakeLayer, { type SnakePlayback } from '../arena/SnakeLayer'
import type { MatchMode } from '../matches/settings'
import type { Cell } from '../matches/socket'
import type { Arena, PlacedObject, Result } from './api'
import { arenaObjects } from './mapDraft'
import MapPaint, { type MapPaintOptions } from './MapPaint'

const colors = ['#377a44', '#265e9d', '#ae510b', '#784594']
const legend = {
  normal: 'Обычная еда',
  gold: 'Золотая еда',
  poison: 'Яд',
  obstacle: 'Препятствие',
  water: 'Вода',
  shield: 'Щит',
} as const

export function ArenaBoard({
  arena,
  layout,
  paint,
  ...playback
}: {
  arena: Arena
  layout?: PlacedObject[] | null
  paint?: MapPaintOptions
} & SnakePlayback) {
  function position([x, y]: Cell): CSSProperties {
    return {
      left: `${(x / arena.width) * 100}%`,
      top: `${(y / arena.height) * 100}%`,
    }
  }

  const objects = layout ?? arenaObjects(arena)

  return (
    <section className="algorithm-field" aria-label="Игровое поле">
      <div className="match-field-caption">
        <h2>Игровое поле</h2>
        <span>
          {arena.width} × {arena.height} · Такт {arena.tick}/{arena.tick_limit}
        </span>
      </div>
      <div
        aria-hidden={paint ? undefined : true}
        className="algorithm-board"
        style={
          { '--columns': arena.width, '--rows': arena.height } as CSSProperties
        }
      >
        {objects.map(({ cell, kind }) => (
          <span
            key={cell.join(',')}
            className={`arena-cell arena-${kind}`}
            style={position(cell)}
          />
        ))}
        <SnakeLayer
          width={arena.width}
          height={arena.height}
          tick={arena.tick}
          snakes={arena.snakes}
          colors={colors}
          {...playback}
        />
        {paint && (
          <MapPaint
            key={`${arena.width}:${arena.height}`}
            width={arena.width}
            height={arena.height}
            {...paint}
          />
        )}
      </div>
      <ul className="arena-legend" aria-label="Обозначения поля">
        {Object.entries(legend).map(([kind, name]) => (
          <li key={kind}>
            <span aria-hidden="true" className={`arena-${kind}`} />
            {name}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ArenaResults({
  arena,
  versionNames = {},
  label,
}: {
  arena: Arena
  versionNames?: Record<number, string>
  label?: string
}) {
  if (!arena.finished) {
    return (
      <ul className="match-team-list" aria-label="Очки участников">
        {arena.snakes.map((snake, index) => (
          <li key={snake.id}>
            <span>
              <span
                className="match-team-color"
                style={{ backgroundColor: colors[index] }}
              />
              {snake.name}
            </span>
            <span>
              {snake.score} очк. · {snake.length} кл.
              {!snake.alive
                ? ' · Погибла'
                : snake.effects?.shield_ticks
                  ? ` · Щит (${snake.effects.shield_ticks})`
                  : snake.movement?.slowed
                    ? ' · Замедлена'
                    : ''}
            </span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <RoundResults
      mode={arena.mode}
      winners={arena.winners}
      results={arena.results}
      versionNames={versionNames}
      label={label}
    />
  )
}

export function RoundResults({
  mode,
  winners,
  results,
  versionNames,
  label = 'Результаты матча',
}: {
  mode: MatchMode
  winners: number[]
  results: Result[]
  versionNames: Record<number, string>
  label?: string
}) {
  const winnerNames = results
    .filter((row) => winners.includes(row.id))
    .map((row) => row.name)
  const outcome = winnerNames.length > 1 ? 'Ничья' : 'Победитель'
  const criterion = mode === 'score_attack' ? ' по очкам' : ''
  return (
    <div className="match-table-wrap">
      <p className="match-result" role="status">
        {winnerNames.length === 0
          ? 'Победителя нет'
          : `${outcome}${criterion} · ${winnerNames.join(', ')}`}
      </p>
      {results.length > 0 && (
        <table className="match-table match-results-table" aria-label={label}>
          <thead>
            <tr>
              <th scope="col">Место</th>
              <th scope="col">Участник</th>
              <th scope="col">Очки</th>
              <th scope="col">Длина</th>
              <th scope="col">Статус</th>
            </tr>
          </thead>
          <tbody>
            {results.map((row) => (
              <tr key={row.id}>
                <td>{row.place}</td>
                <th scope="row">
                  {row.name}
                  {versionNames[row.id] && (
                    <small className="arena-version">
                      {versionNames[row.id]}
                    </small>
                  )}
                </th>
                <td>{row.score}</td>
                <td>{row.length}</td>
                <td>{row.alive ? 'Выжила' : 'Погибла'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
