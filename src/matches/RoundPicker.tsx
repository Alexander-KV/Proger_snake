export default function RoundPicker({
  count,
  available,
  skipped = [],
  current,
  selected,
  onSelect,
}: {
  count: number
  available: number[]
  skipped?: number[]
  current?: number
  selected?: number
  onSelect: (number: number) => void
}) {
  return (
    <div
      className="match-history-rounds"
      role="group"
      aria-label="Раунды матча"
    >
      {Array.from({ length: count }, (_, index) => {
        const number = index + 1
        const enabled = available.includes(number)
        const status = skipped.includes(number)
          ? 'Пропущен'
          : enabled
            ? 'Завершён'
            : number === current
              ? 'Текущий'
              : 'Не сыгран'
        return (
          <button
            key={number}
            type="button"
            className="match-button"
            aria-pressed={selected === number}
            disabled={!enabled}
            onClick={() => onSelect(number)}
          >
            Раунд {number}
            <small>{status}</small>
          </button>
        )
      })}
    </div>
  )
}
