import { useId, type CSSProperties } from 'react'

const names = [
  'Без скина',
  'Диагональ',
  'Горошек',
  'Шахматы',
  'Кольца',
  'Чешуя',
  'Кресты',
  'Ромбы',
  'Зигзаг',
  'Волны',
  'Звёзды',
]

const preview = [
  [11, 2],
  [10, 2],
  [9, 2],
  [8, 2],
  [7, 2],
  [6, 2],
  [6, 3],
  [6, 4],
  [5, 4],
  [4, 4],
  [3, 4],
  [2, 4],
  [2, 5],
]

export default function SnakeSkinMenu({
  color,
  skin,
  disabled,
  onSelect,
}: {
  color: string
  skin: number | undefined
  disabled: boolean
  onSelect: (skin: number | null) => void
}) {
  const heading = useId()
  const selected = skin ?? 0

  function select(index: number) {
    if (!disabled && index !== selected) onSelect(index || null)
  }

  function move(direction: -1 | 1) {
    select((selected + direction + names.length) % names.length)
  }

  return (
    <section
      className="snake-skins match-setup-panel"
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (
          disabled ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        move(event.key === 'ArrowLeft' ? -1 : 1)
      }}
    >
      <h2 id={heading}>Скин змейки</h2>
      <div className="snake-skin-carousel">
        <div
          className="snake-skin-preview"
          role="img"
          aria-label="Змейка вашей команды"
        >
          <div
            key={selected}
            className="snake-skin-drawing"
            data-skin={skin}
            style={{ '--snake': color } as CSSProperties}
            aria-hidden="true"
          >
            {preview.map(([gridColumn, gridRow], segment) => (
              <span
                key={segment}
                className={segment === 0 ? 'arena-head' : 'arena-body'}
                style={{ gridColumn, gridRow }}
              />
            ))}
          </div>
        </div>
        <div className="snake-skin-carousel-controls">
          <button
            className="match-button snake-skin-arrow"
            type="button"
            aria-label="Предыдущий скин"
            aria-disabled={disabled || undefined}
            onClick={() => move(-1)}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <div
            className="snake-skin-caption"
            aria-live="polite"
            aria-atomic="true"
          >
            <strong>{names[selected]}</strong>
            <span>
              {selected + 1} из {names.length}
            </span>
          </div>
          <button
            className="match-button snake-skin-arrow"
            type="button"
            aria-label="Следующий скин"
            aria-disabled={disabled || undefined}
            onClick={() => move(1)}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </div>
      <ul className="snake-skins-list" aria-label="Варианты скина">
        {names.map((name, index) => (
          <li key={name}>
            <button
              className="match-button snake-skin-option"
              type="button"
              aria-pressed={selected === index}
              aria-disabled={disabled || undefined}
              onClick={() => select(index)}
            >
              {name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
