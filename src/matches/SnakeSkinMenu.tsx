import { type CSSProperties } from 'react'

const patterns = [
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
  { gridColumn: 4, gridRow: 2 },
  { gridColumn: 3, gridRow: 2 },
  { gridColumn: 2, gridRow: 2 },
  { gridColumn: 2, gridRow: 3 },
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
  const selected = skin ?? 0
  const names = ['Без скина', ...patterns]

  return (
    <section
      className="snake-skins match-setup-panel"
      aria-labelledby="snake-skins-title"
    >
      <h2 id="snake-skins-title">Скин змейки</h2>
      <div className="snake-skins-layout">
        <div
          className="snake-skin-preview"
          role="img"
          aria-label={`Превью змейки из четырёх клеток. ${names[selected]}`}
          data-skin={skin}
          style={{ '--snake': color } as CSSProperties}
        >
          {preview.map((position, segment) => (
            <span
              key={segment}
              className={segment === 0 ? 'arena-head' : 'arena-body'}
              style={position}
            />
          ))}
        </div>
        <ul className="snake-skins-list" aria-label="Варианты скина">
          {names.map((name, index) => (
            <li key={name}>
              <button
                className="match-button snake-skin-option"
                type="button"
                aria-pressed={selected === index}
                disabled={disabled}
                onClick={() => onSelect(index || null)}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
